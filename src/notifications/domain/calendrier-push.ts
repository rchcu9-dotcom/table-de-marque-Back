/** Au-delà, l'appel n'a plus d'intérêt : ni le back ni le service push ne livrent. */
export const VALIDITE_MS = 600_000;

/** Nouveaux essais, comptés depuis l'appel : 15 s, puis 1, 3, 6 et 9 min. */
export const JALONS_MS = [15_000, 60_000, 180_000, 360_000, 540_000] as const;

export function finValidite(appelAt: Date): Date {
  return new Date(appelAt.getTime() + VALIDITE_MS);
}

/**
 * Date du prochain essai après un échec, ou null s'il n'y en a plus. `attendreMs` est le
 * délai demandé par le service push (Retry-After) : il repousse l'essai, sans l'avancer.
 */
export function prochaineTentative(
  appelAt: Date,
  maintenant: Date,
  attendreMs = 0,
): Date | null {
  const debut = appelAt.getTime();
  const jalon = JALONS_MS.map((j) => debut + j).find(
    (t) => t > maintenant.getTime(),
  );
  if (jalon === undefined) return null;
  const date = Math.max(jalon, maintenant.getTime() + attendreMs);
  return date < debut + VALIDITE_MS ? new Date(date) : null;
}
