// Retour arrière d'une bascule de saison des TA_* (spec planning-confirmation-garde-fou-
// changement-saison, critère 4, architecture B14). Logique partagée par les deux points
// d'entrée gardés :
//   - scripts/table-de-marque-test-db/restaurer-dump-ta.ts  (base *_test uniquement, ADR-002) ;
//   - scripts/prod-bascule/restaurer-dump-ta-prod.ts         (prod, essai à blanc par défaut).
// Hors application : un retour arrière ne dépend pas d'un back déployé.
//
// Source : un fichier téléchargé depuis l'assistant (JSON ou gzip), ou le blob stocké d'une
// bascule (planning_bascule_dumps). Accepte aussi un export brut de
// GET /inscription/editions/:id/export-ta (5 tables TA_*, sans enveloppe).
import { gunzipSync } from 'zlib';
import { Prisma, PrismaClient } from '@prisma/client';

// ── Fonctions pures (testées par test/scripts/restauration-ta.spec.ts) ─────────────────

export const TABLES_TA = ['TA_MATCHS', 'ta_equipes', 'ta_classement', 'ta_joueurs', 'ta_configuration'] as const;
export const TABLES_COMPLEMENTS = [
  'planning_match_slots',
  'match_live',
  'match_but',
  'match_penalite',
  'match_preparation',
  'match_evenements',
] as const;
/** Absentes des dumps antérieurs à leur création : leur absence n'est pas une erreur. */
const TABLES_FACULTATIVES: readonly string[] = ['match_evenements'];
export type TableRestauree = (typeof TABLES_TA)[number] | (typeof TABLES_COMPLEMENTS)[number];

/** Clé du dump → modèle Prisma (nom de modèle et délégué du client). */
export const MODELES: Record<TableRestauree, { modele: string; delegue: string }> = {
  TA_MATCHS: { modele: 'TaMatch', delegue: 'taMatch' },
  ta_equipes: { modele: 'TaEquipe', delegue: 'taEquipe' },
  ta_classement: { modele: 'TaClassement', delegue: 'taClassement' },
  ta_joueurs: { modele: 'TaJoueur', delegue: 'taJoueur' },
  ta_configuration: { modele: 'TaConfiguration', delegue: 'taConfiguration' },
  planning_match_slots: { modele: 'PlanningMatchSlot', delegue: 'planningMatchSlot' },
  match_live: { modele: 'MatchLive', delegue: 'matchLive' },
  match_but: { modele: 'MatchBut', delegue: 'matchBut' },
  match_penalite: { modele: 'MatchPenalite', delegue: 'matchPenalite' },
  match_preparation: { modele: 'MatchPreparation', delegue: 'matchPreparation' },
  match_evenements: { modele: 'MatchEvenement', delegue: 'matchEvenement' },
};

/** Ordre de suppression (enfants d'abord) ; l'insertion se fait dans l'ordre inverse. */
export const ORDRE_SUPPRESSION: readonly TableRestauree[] = [
  'match_but',
  'match_penalite',
  'match_live',
  'match_preparation',
  'match_evenements',
  'planning_match_slots',
  'TA_MATCHS',
  'ta_classement',
  'ta_joueurs',
  'ta_equipes',
  'ta_configuration',
];

export type DumpRestaurable = {
  /** null pour un export brut sans enveloppe. */
  exporteLe: string | null;
  editionId: number | null;
  editionSortanteId: number | null;
  /** Tables à restaurer : les 5 TA_* toujours, les compléments s'ils sont dans le dump. */
  tables: Partial<Record<TableRestauree, Record<string, unknown>[]>>;
  compteurs: Partial<Record<TableRestauree, number>>;
};

const estGzip = (b: Buffer) => b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b;

/** Décode un fichier de dump (gzip ou JSON) et vérifie sa cohérence. Lève une Error explicite. */
export function lireDump(contenu: Buffer): DumpRestaurable {
  const texte = (estGzip(contenu) ? gunzipSync(contenu) : contenu).toString('utf8');
  let brut: unknown;
  try {
    brut = JSON.parse(texte);
  } catch {
    throw new Error('Dump illisible : JSON invalide');
  }
  if (!brut || typeof brut !== 'object') throw new Error('Dump illisible : objet attendu');
  const obj = brut as Record<string, unknown>;

  const enveloppe = obj.formatVersion !== undefined;
  if (enveloppe && obj.formatVersion !== 1) {
    throw new Error(`Version de dump inconnue : ${String(obj.formatVersion)}`);
  }
  const payload = (enveloppe ? obj.payload : obj) as Record<string, unknown> | undefined;
  const complements = (enveloppe ? obj.complements : undefined) as Record<string, unknown> | undefined;
  const compteursDump = (enveloppe ? obj.compteurs : undefined) as Record<string, number> | undefined;
  if (!payload || typeof payload !== 'object') throw new Error('Dump incomplet : payload absent');

  const tables: DumpRestaurable['tables'] = {};
  const compteurs: DumpRestaurable['compteurs'] = {};
  const prendre = (t: TableRestauree, source: Record<string, unknown> | undefined, obligatoire: boolean) => {
    const rows = source?.[t];
    if (rows === undefined && !obligatoire) return;
    if (!Array.isArray(rows)) throw new Error(`Table ${t} absente du dump`);
    if (compteursDump && compteursDump[t] !== rows.length) {
      throw new Error(`Table ${t} : ${rows.length} ligne(s), compteur ${compteursDump[t]}`);
    }
    tables[t] = rows as Record<string, unknown>[];
    compteurs[t] = rows.length;
  };
  for (const t of TABLES_TA) prendre(t, payload, true);
  for (const t of TABLES_COMPLEMENTS) prendre(t, complements, enveloppe && !TABLES_FACULTATIVES.includes(t));

  return {
    exporteLe: enveloppe ? String(obj.exporteLe) : null,
    editionId: enveloppe ? ((obj.editionId as number | null) ?? null) : null,
    editionSortanteId: enveloppe ? ((obj.editionSortanteId as number | null) ?? null) : null,
    tables,
    compteurs,
  };
}

export type TypeChamp = 'DateTime' | 'Bytes' | 'autre';

/**
 * Remet une ligne JSON au format attendu par Prisma : dates ISO → Date,
 * `{ $buffer }` / `{ type: 'Buffer', data }` → Buffer, champs inconnus du modèle retirés.
 */
export function reviverLigne(
  ligne: Record<string, unknown>,
  champs: Map<string, TypeChamp>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [cle, valeur] of Object.entries(ligne)) {
    const type = champs.get(cle);
    if (!type) continue;
    if (valeur == null) {
      out[cle] = null;
    } else if (type === 'DateTime' && typeof valeur === 'string') {
      const d = new Date(valeur);
      if (Number.isNaN(d.getTime())) throw new Error(`Date invalide pour ${cle} : ${valeur}`);
      out[cle] = d;
    } else if (type === 'Bytes' && typeof valeur === 'object') {
      const v = valeur as { $buffer?: string; type?: string; data?: number[] };
      out[cle] = v.$buffer != null ? Buffer.from(v.$buffer, 'base64') : Buffer.from(v.data ?? []);
    } else {
      out[cle] = valeur;
    }
  }
  return out;
}

/** Écarts entre les comptes attendus (dump) et les comptes relus après restauration. */
export function ecartsComptes(
  attendus: Partial<Record<TableRestauree, number>>,
  relus: Partial<Record<TableRestauree, number>>,
): string[] {
  return (Object.keys(attendus) as TableRestauree[])
    .filter((t) => attendus[t] !== relus[t])
    .map((t) => `${t} : ${relus[t] ?? '?'} ligne(s) relue(s), ${attendus[t]} attendue(s)`);
}

// ── Accès base ───────────────────────────────────────────────────────────────────────

type Delegue = {
  count: () => Promise<number>;
  deleteMany: (a?: unknown) => Promise<{ count: number }>;
  createMany: (a: { data: unknown[] }) => Promise<{ count: number }>;
};
type ClientOuTx = PrismaClient | Prisma.TransactionClient;
const delegue = (p: ClientOuTx, t: TableRestauree) =>
  (p as unknown as Record<string, Delegue>)[MODELES[t].delegue];

function champsDuModele(modele: string): Map<string, TypeChamp> {
  const m = Prisma.dmmf.datamodel.models.find((x) => x.name === modele);
  if (!m) throw new Error(`Modèle Prisma ${modele} introuvable`);
  return new Map(
    m.fields
      .filter((f) => f.kind === 'scalar' || f.kind === 'enum')
      .map((f) => [f.name, f.type === 'DateTime' ? 'DateTime' : f.type === 'Bytes' ? 'Bytes' : 'autre']),
  );
}

export async function lireDumpDeBascule(prisma: PrismaClient, basculeId: number): Promise<Buffer> {
  const b = await prisma.planningBasculeSaison.findUnique({ where: { id: basculeId }, include: { dump: true } });
  if (!b) throw new Error(`Bascule ${basculeId} introuvable`);
  if (!b.dump) throw new Error(`La bascule ${basculeId} n'a pas de dump stocké`);
  return Buffer.from(b.dump.contenu);
}

export async function comptesActuels(
  prisma: ClientOuTx,
  tables: readonly TableRestauree[],
): Promise<Partial<Record<TableRestauree, number>>> {
  const out: Partial<Record<TableRestauree, number>> = {};
  for (const t of tables) out[t] = await delegue(prisma, t).count();
  return out;
}

/** Confirmations de planning enregistrées après le dump (elles seraient écrasées). */
export async function confirmationsPosterieures(prisma: PrismaClient, dump: DumpRestaurable): Promise<number> {
  if (!dump.exporteLe) return 0;
  return prisma.planningConfirmation.count({ where: { confirmedAt: { gt: new Date(dump.exporteLe) } } });
}

export type RapportRestauration = {
  supprimees: Partial<Record<TableRestauree, number>>;
  inserees: Partial<Record<TableRestauree, number>>;
  relues: Partial<Record<TableRestauree, number>>;
  equipeRefIdsRetires: number;
};

/**
 * Restauration en une transaction : vide les tables présentes dans le dump, les réinsère,
 * relit les comptes et annule tout en cas d'écart. Les EQUIPE_REF_ID qui ne pointent plus
 * vers le référentiel sont remis à NULL (FK SET NULL d'origine).
 */
export async function restaurer(
  prisma: PrismaClient,
  dump: DumpRestaurable,
  opts: { basculeId?: number | null } = {},
): Promise<RapportRestauration> {
  const presentes = ORDRE_SUPPRESSION.filter((t) => dump.tables[t] !== undefined);
  const refIds = new Set(
    (await prisma.inscEquipeReferentiel.findMany({ select: { id: true } })).map((r) => r.id),
  );

  return prisma.$transaction(
    async (tx) => {
      const rapport: RapportRestauration = { supprimees: {}, inserees: {}, relues: {}, equipeRefIdsRetires: 0 };
      for (const t of presentes) {
        rapport.supprimees[t] = (await delegue(tx, t).deleteMany({})).count;
      }
      for (const t of [...presentes].reverse()) {
        const champs = champsDuModele(MODELES[t].modele);
        const lignes = (dump.tables[t] ?? []).map((l) => reviverLigne(l, champs));
        if (t === 'ta_equipes') {
          for (const l of lignes) {
            if (l.equipeRefId != null && !refIds.has(Number(l.equipeRefId))) {
              l.equipeRefId = null;
              rapport.equipeRefIdsRetires++;
            }
          }
        }
        if (t === 'match_evenements') {
          // Ne pas renvoyer d'anciens événements au webhook (ADR-009) : ils restent lisibles par l'API.
          for (const l of lignes) {
            if (l.envoiStatut === 'EN_ATTENTE') Object.assign(l, { envoiStatut: 'ECHEC', envoiProchaineAt: null });
          }
        }
        rapport.inserees[t] = lignes.length ? (await delegue(tx, t).createMany({ data: lignes })).count : 0;
      }
      rapport.relues = await comptesActuels(tx, presentes);
      const ecarts = ecartsComptes(dump.compteurs, rapport.relues);
      if (ecarts.length > 0) {
        throw new Error(`Restauration annulée, comptes incohérents :\n  - ${ecarts.join('\n  - ')}`);
      }
      // Instantanés du cache public : régénérés par le back à la prochaine lecture.
      await tx.taCacheSnapshot.deleteMany({});
      if (opts.basculeId != null) {
        await tx.planningBasculeSaison.update({
          where: { id: opts.basculeId },
          data: { statut: 'ABANDONNEE', abandonneeAt: new Date() },
        });
      }
      return rapport;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

/** Arguments communs aux deux points d'entrée (hors --target / --dry-run / --apply). */
export type ArgsRestauration = { fichier: string | null; basculeId: number | null; forcer: boolean };

/** Sépare les arguments propres à la restauration de ceux du garde-fou. */
export function parserArgsRestauration(argv: string[]): { restauration: ArgsRestauration; reste: string[] } {
  const restauration: ArgsRestauration = { fichier: null, basculeId: null, forcer: false };
  const reste: string[] = [];
  for (const arg of argv) {
    if (arg.startsWith('--fichier=')) restauration.fichier = arg.slice('--fichier='.length);
    else if (arg.startsWith('--bascule=')) {
      const id = Number(arg.slice('--bascule='.length));
      if (!Number.isInteger(id) || id <= 0) throw new Error(`--bascule invalide : ${arg}`);
      restauration.basculeId = id;
    } else if (arg === '--forcer') restauration.forcer = true;
    else reste.push(arg);
  }
  if (!restauration.fichier && restauration.basculeId == null) {
    throw new Error('Source obligatoire : --fichier=<dump.json|.gz> ou --bascule=<id>');
  }
  return { restauration, reste };
}

export function resumeDump(dump: DumpRestaurable): string {
  const lignes = (Object.keys(dump.compteurs) as TableRestauree[]).map(
    (t) => `  ${t.padEnd(22)} ${String(dump.compteurs[t]).padStart(6)} ligne(s)`,
  );
  return [
    `Dump exporté le ${dump.exporteLe ?? '(export brut, date inconnue)'} — édition entrante ${dump.editionId ?? '?'}, sortante ${dump.editionSortanteId ?? '?'}`,
    ...lignes,
  ].join('\n');
}
