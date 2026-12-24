/**
 * Enveloppe du dump de bascule (architecture B6/B7), pure.
 *
 * `payload` contient les 5 tables TA_* exportées par ExportTaUseCase (critère 2) ;
 * `complements` les tables vidées en plus par la purge (match_*, planning_match_slots,
 * cf. decisions.json), pour que la restauration soit complète.
 */
export const TABLES_TA = [
  'TA_MATCHS',
  'ta_equipes',
  'ta_classement',
  'ta_joueurs',
  'ta_configuration',
] as const;
export type TableTa = (typeof TABLES_TA)[number];

export const TABLES_COMPLEMENTS = [
  'planning_match_slots',
  'match_live',
  'match_but',
  'match_penalite',
  'match_preparation',
  'match_evenements',
] as const;
export type TableComplement = (typeof TABLES_COMPLEMENTS)[number];

export type TableDump = TableTa | TableComplement;

export const FORMAT_DUMP_VERSION = 1;

export type EnveloppeDumpTa = {
  formatVersion: typeof FORMAT_DUMP_VERSION;
  editionId: number;
  editionSortanteId: number | null;
  exporteLe: string;
  compteurs: Record<TableDump, number>;
  payload: Record<TableTa, unknown[]>;
  complements: Record<TableComplement, unknown[]>;
};

export class DumpInvalideError extends Error {}

export function envelopper(input: {
  editionId: number;
  editionSortanteId: number | null;
  maintenant: Date;
  payload: Record<TableTa, unknown[]>;
  complements: Record<TableComplement, unknown[]>;
}): EnveloppeDumpTa {
  const compteurs = {} as Record<TableDump, number>;
  for (const t of TABLES_TA) compteurs[t] = input.payload[t].length;
  for (const t of TABLES_COMPLEMENTS)
    compteurs[t] = input.complements[t].length;
  return {
    formatVersion: FORMAT_DUMP_VERSION,
    editionId: input.editionId,
    editionSortanteId: input.editionSortanteId,
    exporteLe: input.maintenant.toISOString(),
    compteurs,
    payload: input.payload,
    complements: input.complements,
  };
}

/** Lève DumpInvalideError si l'enveloppe est incomplète ou incohérente. */
export function verifierEnveloppe(e: unknown): asserts e is EnveloppeDumpTa {
  if (!e || typeof e !== 'object')
    throw new DumpInvalideError('Dump illisible : objet attendu');
  const env = e as Partial<EnveloppeDumpTa>;
  if (env.formatVersion !== FORMAT_DUMP_VERSION) {
    throw new DumpInvalideError(
      `Version de dump inconnue : ${String(env.formatVersion)}`,
    );
  }
  if (!env.payload || !env.complements || !env.compteurs) {
    throw new DumpInvalideError(
      'Dump incomplet : payload, complements et compteurs attendus',
    );
  }
  for (const t of TABLES_TA) {
    const rows = (env.payload as Record<string, unknown>)[t];
    if (!Array.isArray(rows))
      throw new DumpInvalideError(`Table ${t} absente du dump`);
    if (env.compteurs[t] !== rows.length) {
      throw new DumpInvalideError(
        `Table ${t} : ${rows.length} ligne(s), compteur ${env.compteurs[t]}`,
      );
    }
  }
  for (const t of TABLES_COMPLEMENTS) {
    const rows = (env.complements as Record<string, unknown>)[t];
    if (!Array.isArray(rows))
      throw new DumpInvalideError(`Table ${t} absente du dump`);
    if (env.compteurs[t] !== rows.length) {
      throw new DumpInvalideError(
        `Table ${t} : ${rows.length} ligne(s), compteur ${env.compteurs[t]}`,
      );
    }
  }
}

/** Tables dont le compte actuel diffère du dump (dump périmé si non vide). */
export function tablesModifiees(
  compteursDump: Record<TableDump, number>,
  compteursActuels: Record<TableDump, number>,
): TableDump[] {
  return [...TABLES_TA, ...TABLES_COMPLEMENTS].filter(
    (t) => compteursDump[t] !== compteursActuels[t],
  );
}

/** JSON.stringify sûr pour Prisma : BigInt → nombre, Buffer → base64, Decimal → chaîne. */
export function serialiserDump(env: EnveloppeDumpTa): string {
  return JSON.stringify(env, (_k, v: unknown) => {
    if (typeof v === 'bigint') return Number(v);
    if (
      v &&
      typeof v === 'object' &&
      (v as { type?: string }).type === 'Buffer'
    ) {
      return {
        $buffer: Buffer.from((v as { data: number[] }).data).toString('base64'),
      };
    }
    return v;
  });
}
