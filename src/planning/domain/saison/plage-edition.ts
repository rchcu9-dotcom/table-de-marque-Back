/**
 * Plage d'une édition pour le garde-fou de saison (architecture B2) : du premier
 * jour de compétition à 00:00:00 au lendemain du dernier jour (borne exclue).
 *
 * Les DATEHEURE de TA_MATCHS sont naïves (sans fuseau) : la plage est donc
 * exprimée en chaînes `YYYY-MM-DD HH:MM:SS`, comparées en SQL telles quelles,
 * jamais via un `Date` JS (qui serait interprété en UTC).
 */
export type PlageEdition = { debut: string; finExclue: string };

const JOUR = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` du lendemain, sans passer par le fuseau local. */
export function lendemain(jour: string): string {
  const m = JOUR.exec(jour);
  if (!m) throw new Error(`Date de jour invalide : ${jour}`);
  const d = new Date(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1),
  );
  return d.toISOString().slice(0, 10);
}

/** Jour `YYYY-MM-DD` d'une date de jour Prisma (@db.Date, lue à 00:00 UTC). */
export function jourDe(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** null si l'édition n'a aucun jour de compétition. */
export function plageEdition(joursDates: string[]): PlageEdition | null {
  const jours = joursDates.filter((j) => JOUR.test(j)).sort();
  if (jours.length === 0) return null;
  return {
    debut: `${jours[0]} 00:00:00`,
    finExclue: `${lendemain(jours[jours.length - 1])} 00:00:00`,
  };
}

/** Comparaison lexicographique sur `YYYY-MM-DD HH:MM:SS` (équivalente à l'ordre chronologique). */
export function estHorsPlage(dateHeure: string, plage: PlageEdition): boolean {
  return dateHeure < plage.debut || dateHeure >= plage.finExclue;
}
