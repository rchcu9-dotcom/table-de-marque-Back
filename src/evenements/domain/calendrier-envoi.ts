/** Attente avant chaque relance, après l'échec de la tentative précédente (spec §4). */
export const DELAIS_RELANCE_MS = [
  5_000, 30_000, 120_000, 600_000, 1_800_000,
] as const;

/** Premier envoi + cinq relances. */
export const TENTATIVES_MAX = DELAIS_RELANCE_MS.length + 1;

/** Date de la prochaine tentative, ou null si l'envoi est en échec définitif. */
export function prochaineTentative(
  tentativesFaites: number,
  maintenant: Date,
): Date | null {
  if (tentativesFaites >= TENTATIVES_MAX) return null;
  const delai = DELAIS_RELANCE_MS[Math.max(0, tentativesFaites - 1)];
  return new Date(maintenant.getTime() + delai);
}
