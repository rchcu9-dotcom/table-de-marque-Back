// Retour arrière d'une bascule de saison sur la base de PRODUCTION (rchcu11_tournoi), B14.
// Pendant d'ADR-002, comme bascule-prod.ts : ne peut atteindre QUE la prod, URL lue
// uniquement dans PROD_DATABASE_URL (jamais .env.local). Essai à blanc par défaut ;
// --apply seulement après validation de Lionel. Avant toute écriture, l'état courant des
// tables restaurées est sauvegardé dans out/ (relu et vérifié).
//
// Usage (depuis back/) :
//   PROD_DATABASE_URL='mysql://…/rchcu11_tournoi?ssl=true' \
//     npx tsx scripts/prod-bascule/restaurer-dump-ta-prod.ts --target=rchcu11_tournoi --bascule=<id>
//   PROD_DATABASE_URL=… npx tsx scripts/prod-bascule/restaurer-dump-ta-prod.ts --target=rchcu11_tournoi --bascule=<id> --apply
//   (--fichier=<dump.json|.gz> à la place de --bascule ; --forcer si un planning a été confirmé après le dump)
import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { parseDatabaseTarget } from '../table-de-marque-test-db/lib';
import {
  confirmationsPosterieures,
  comptesActuels,
  lireDump,
  lireDumpDeBascule,
  parserArgsRestauration,
  restaurer,
  resumeDump,
  MODELES,
  ORDRE_SUPPRESSION,
} from '../lib/restauration-ta';

const PROD_DATABASE = 'rchcu11_tournoi';
const OUT_DIR = path.resolve(__dirname, 'out');

function redact(message: string, url: string): string {
  let out = message.split(url).join('[PROD_DATABASE_URL]');
  try {
    const { password } = new URL(url);
    for (const secret of [password, decodeURIComponent(password)]) {
      if (secret.length >= 6) out = out.split(secret).join('***');
    }
  } catch {
    /* URL invalide : rejetée plus tôt */
  }
  return out;
}

const json = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? Number(v) : v));

async function sauvegarderEtatCourant(prisma: PrismaClient, stamp: string): Promise<string> {
  const etat: Record<string, unknown[]> = {};
  for (const t of ORDRE_SUPPRESSION) {
    const d = (prisma as unknown as Record<string, { findMany: () => Promise<unknown[]> }>)[MODELES[t].delegue];
    etat[t] = await d.findMany();
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `dump-avant-restauration-ta-${stamp}.json`);
  fs.writeFileSync(file, json(etat));
  const relu = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown[]>;
  for (const t of ORDRE_SUPPRESSION) {
    if (!Array.isArray(relu[t]) || relu[t].length !== etat[t].length) {
      throw new Error(`Sauvegarde préalable invalide pour ${t} : restauration annulée.`);
    }
  }
  return file;
}

async function main(url: string): Promise<number> {
  const { restauration, reste } = parserArgsRestauration(process.argv.slice(2));
  let cible: string | null = null;
  let apply = false;
  for (const arg of reste) {
    if (arg.startsWith('--target=')) cible = arg.slice('--target='.length);
    else if (arg === '--apply') apply = true;
    else throw new Error(`Argument inconnu : ${arg}`);
  }

  const target = parseDatabaseTarget(url);
  if (target.database !== PROD_DATABASE) {
    throw new Error(`Refus : PROD_DATABASE_URL vise « ${target.database} », seule « ${PROD_DATABASE} » est autorisée.`);
  }
  if (cible !== PROD_DATABASE) throw new Error(`Refus : --target=${PROD_DATABASE} est obligatoire.`);

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const [server] = await prisma.$queryRawUnsafe<{ db: string | null; version: string }[]>(
      'SELECT DATABASE() AS db, VERSION() AS version',
    );
    if (server.db !== PROD_DATABASE) throw new Error(`Refus : le serveur indique être connecté à « ${server.db} ».`);
    console.log(`Cible : ${target.host}:${target.port} / « ${server.db} » — ${server.version}`);

    const contenu = restauration.fichier
      ? fs.readFileSync(path.resolve(restauration.fichier))
      : await lireDumpDeBascule(prisma, restauration.basculeId as number);
    const dump = lireDump(contenu);
    console.log(`\n${resumeDump(dump)}`);

    const actuels = await comptesActuels(prisma, ORDRE_SUPPRESSION);
    console.log('\nÉtat actuel (sera remplacé) :');
    for (const t of ORDRE_SUPPRESSION) {
      if (dump.tables[t] !== undefined) console.log(`  ${t.padEnd(22)} ${String(actuels[t]).padStart(6)} ligne(s)`);
    }

    const posterieures = await confirmationsPosterieures(prisma, dump);
    if (posterieures > 0 && !restauration.forcer) {
      console.error(`\nRefus : ${posterieures} confirmation(s) de planning postérieure(s) au dump. --forcer pour écraser.`);
      return 1;
    }

    if (!apply) {
      console.log('\nEssai à blanc : aucune écriture. Relancer avec --apply (après validation de Lionel).');
      return 0;
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const sauvegarde = await sauvegarderEtatCourant(prisma, stamp);
    console.log(`\nSauvegarde préalable : ${path.relative(process.cwd(), sauvegarde)}`);

    const rapport = await restaurer(prisma, dump, { basculeId: restauration.basculeId });
    const reportFile = path.join(OUT_DIR, `restauration-ta-${stamp}.json`);
    fs.writeFileSync(
      reportFile,
      json({ date: new Date().toISOString(), host: target.host, database: server.db, basculeId: restauration.basculeId,
        fichier: restauration.fichier ? path.basename(restauration.fichier) : null, sauvegarde: path.basename(sauvegarde),
        exporteLe: dump.exporteLe, avant: actuels, rapport }),
    );
    console.log(`Rapport (sans secret) : ${path.relative(process.cwd(), reportFile)}`);
    console.log('Résultat : SUCCÈS (comptes conformes au dump). Le cache du back de prod expire au prochain TTL.');
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

const url = process.env.PROD_DATABASE_URL ?? '';
main(url).then(
  (code) => process.exit(code),
  (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    console.error(`ÉCHEC : ${url ? redact(text, url) : text}`);
    process.exit(1);
  },
);
