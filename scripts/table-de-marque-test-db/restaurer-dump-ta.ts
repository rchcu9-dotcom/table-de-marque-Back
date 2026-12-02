// Retour arrière d'une bascule de saison sur la base de TEST uniquement (critère 4, B14).
// Garde ADR-002 : --target obligatoire et égal à la base de DATABASE_URL, refus de toute
// base hors *_test (openGuardedClient). Logique partagée : scripts/lib/restauration-ta.ts.
//
// Usage (depuis back/) :
//   npx tsx scripts/table-de-marque-test-db/restaurer-dump-ta.ts --target=rchcu11_tournoi_test --bascule=3 --dry-run
//   npx tsx scripts/table-de-marque-test-db/restaurer-dump-ta.ts --target=rchcu11_tournoi_test --fichier=out/dump.json
//   … --forcer   : restaure même si un planning a été confirmé après le dump (il sera écrasé)
//
// --bascule=<id> relit le blob stocké et marque la bascule ABANDONNEE ; avec --fichier, il
// ne sert qu'à marquer la bascule.
import * as fs from 'fs';
import * as path from 'path';
import { openGuardedClient, runMain } from './guard';
import {
  confirmationsPosterieures,
  comptesActuels,
  lireDump,
  lireDumpDeBascule,
  parserArgsRestauration,
  restaurer,
  resumeDump,
  ORDRE_SUPPRESSION,
} from '../lib/restauration-ta';

if (require.main === module) runMain(async () => {
  const { restauration, reste } = parserArgsRestauration(process.argv.slice(2));
  const { prisma, target, args } = await openGuardedClient(reste);
  try {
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
      console.error(
        `\nRefus : ${posterieures} confirmation(s) de planning postérieure(s) au dump ; la restauration écraserait ces matchs. Relancer avec --forcer si c'est voulu.`,
      );
      return 1;
    }

    if (args.dryRun) {
      console.log('\n--dry-run : dump lisible et cohérent, aucune écriture effectuée.');
      return 0;
    }

    console.log(`\nRestauration sur « ${target.database} » (${target.host})…`);
    const rapport = await restaurer(prisma, dump, { basculeId: restauration.basculeId });
    for (const t of Object.keys(rapport.inserees)) {
      const k = t as keyof typeof rapport.inserees;
      console.log(`  ${t.padEnd(22)} supprimées ${rapport.supprimees[k]}, insérées ${rapport.inserees[k]}, relues ${rapport.relues[k]}`);
    }
    if (rapport.equipeRefIdsRetires > 0) {
      console.log(`  ${rapport.equipeRefIdsRetires} EQUIPE_REF_ID remis à NULL (référentiel supprimé depuis le dump)`);
    }
    if (restauration.basculeId != null) console.log(`  bascule ${restauration.basculeId} → ABANDONNEE`);
    console.log('Résultat : SUCCÈS (comptes conformes au dump). Le cache du back expire au prochain TTL.');
    return 0;
  } finally {
    await prisma.$disconnect();
  }
});
