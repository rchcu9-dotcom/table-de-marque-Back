/**
 * Un résultat est-il « acquis » (le match ne relève plus du mode « En direct »,
 * son score compte, l'écran bascule sur le match suivant) ?
 *
 * Depuis la feature 4 (tdm-validation-resultat-et-impact) : seul VALIDE est acquis.
 * Un match TERMINE reste « En direct » (journal modifiable, résultat à valider).
 * Miroir front : `front/src/utils/modeOperateur.ts` (`resultatAcquis`).
 *
 * @param etatLive état match_live, ou null s'il n'existe pas de ligne match_live
 * @param etatTaMatchs TA_MATCHS.ETAT ('x' = terminé, données héritées)
 */
export const ETATS_LIVE_ACQUIS: ReadonlySet<string> = new Set(['VALIDE']);

export function estResultatAcquis(
  etatLive: string | null,
  etatTaMatchs: string | null | undefined,
): boolean {
  if (etatLive !== null) return ETATS_LIVE_ACQUIS.has(etatLive);
  return (etatTaMatchs ?? '').trim().toLowerCase() === 'x';
}
