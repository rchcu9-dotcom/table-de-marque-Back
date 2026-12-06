/**
 * Score retenu pour un classement de poule (spec tdm-validation-resultat-et-impact
 * §2.2/§3, extrait pour être partagé — spec tournoi-5v5-selon-formule-sportive, Arch A5).
 *
 * - Une ligne `match_live` existe : seul un résultat `VALIDE` compte (en cours,
 *   terminé non validé ou rouvert = rien), même si `TA_MATCHS.ETAT` vaut encore 'x'.
 * - Données héritées, sans ligne `match_live` : `TA_MATCHS` terminé fait foi.
 */
export const ETAT_LIVE_VALIDE = 'VALIDE';

export function scoreRetenuPourClassement(
  ta: { termine: boolean; score1: number | null; score2: number | null },
  live: { etat: string; score1Cache: number; score2Cache: number } | null,
): { scoreA: number; scoreB: number } | null {
  if (live) {
    return live.etat === ETAT_LIVE_VALIDE
      ? { scoreA: live.score1Cache, scoreB: live.score2Cache }
      : null;
  }
  if (ta.termine) {
    return { scoreA: ta.score1 ?? 0, scoreB: ta.score2 ?? 0 };
  }
  return null;
}
