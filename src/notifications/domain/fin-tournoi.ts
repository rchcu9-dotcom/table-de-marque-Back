import { buildParisInstantFromLocalParts } from '@/infrastructure/persistence/mysql/date-paris.utils';

const HEURE_FIN = 6;

/**
 * Fin des notifications : le lendemain du dernier jour de compétition à 6 h, heure de Paris
 * (TOURNOI_DEMARRE est une étape finale, rien d'autre ne marque la fin). null sans jour configuré.
 * `jours` : colonnes DATE, lues par Prisma à minuit UTC.
 */
export function finNotifications(jours: Date[]): Date | null {
  if (jours.length === 0) return null;
  const dernier = new Date(Math.max(...jours.map((j) => j.getTime())));
  dernier.setUTCDate(dernier.getUTCDate() + 1);
  return buildParisInstantFromLocalParts(
    dernier.getUTCFullYear(),
    dernier.getUTCMonth() + 1,
    dernier.getUTCDate(),
    HEURE_FIN,
    0,
  );
}
