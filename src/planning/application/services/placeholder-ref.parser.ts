const POULE_REF_PATTERN = /^placeholder:poule-([A-Z]+)-rang-(\d+)$/;
const GROUPE_REF_PATTERN = /^placeholder:groupe-(\d+)-rang-(\d+)$/;

export type PoulePlaceholder = { pouleCode: string; rangPoule: number };
export type GroupePlaceholder = { groupeId: number; rang: number };

/**
 * Décompose une ref `placeholder:poule-{X}-rang-{N}` en poule/rang.
 * Retourne `null` si la ref n'a pas cette forme (ex. ref déjà résolue ou
 * ref de vainqueur de bracket `placeholder:vainqueur-tT-mM` — celle-ci ne
 * porte pas elle-même son numéro de match source : il est retrouvé via
 * `MatchGenere.refVainqueurProduit` au moment de l'écriture des matchs,
 * pas par décomposition de la ref).
 */
export function parsePoulePlaceholder(ref: string): PoulePlaceholder | null {
  const match = POULE_REF_PATTERN.exec(ref);
  if (!match) return null;
  return { pouleCode: match[1], rangPoule: Number(match[2]) };
}

/**
 * Décompose une ref `placeholder:groupe-{groupeId}-rang-{N}` généralisée.
 * Retourne `null` si la ref n'a pas cette forme.
 * Produite par `GenerationMatchsGrapheService` pour les matchs de bracket
 * et de qualification au sens large.
 */
export function parseGroupePlaceholder(ref: string): GroupePlaceholder | null {
  const match = GROUPE_REF_PATTERN.exec(ref);
  if (!match) return null;
  return { groupeId: Number(match[1]), rang: Number(match[2]) };
}

const EQUIPE_REF_PATTERN = /^ref:(\d+)$/;
const EQUIPE_LIBRE_PATTERN = /^libre:(\d+)$/;

export type EquipePlaceholder =
  | { type: 'REFERENTIEL'; equipeRefId: number }
  | { type: 'LIBRE'; placeId: number };

/**
 * Décompose une ref d'équipe réelle non synchronisée dans ta_equipes, posée
 * par le tirage des poules : `ref:{equipeRefId}` (équipe du référentiel) ou
 * `libre:{placeId}` (équipe libre). Ces côtés partent en EQUIPE_ID NULL avec
 * un slot placeholder sans pouleCode ni numMatchSource : le résolveur
 * automatique les ignore, la synchronisation de la saison (feature 4) les
 * résout. Retourne `null` pour toute autre forme.
 */
export function parseEquipePlaceholder(ref: string): EquipePlaceholder | null {
  const r = EQUIPE_REF_PATTERN.exec(ref);
  if (r) return { type: 'REFERENTIEL', equipeRefId: Number(r[1]) };
  const l = EQUIPE_LIBRE_PATTERN.exec(ref);
  if (l) return { type: 'LIBRE', placeId: Number(l[1]) };
  return null;
}
