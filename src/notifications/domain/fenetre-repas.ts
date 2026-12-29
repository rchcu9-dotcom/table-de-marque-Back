import { finValidite, VALIDITE_MS } from './calendrier-push';

/** Un repas est annoncé 15 minutes avant son heure prévue. */
export const AVANCE_REPAS_MS = 900_000;

export function heureEnvoiRepas(debut: Date): Date {
  return new Date(debut.getTime() - AVANCE_REPAS_MS);
}

/** De 15 minutes (compris) à 5 minutes (non compris) avant le repas : la validité d'un envoi. */
export function repasAAnnoncer(debut: Date, maintenant: Date): boolean {
  const envoi = heureEnvoiRepas(debut);
  return envoi <= maintenant && maintenant < finValidite(envoi);
}

/** Heures de début des repas à annoncer : `apres` non compris, `jusqua` compris. */
export function debutsAAnnoncer(maintenant: Date): {
  apres: Date;
  jusqua: Date;
} {
  const jusqua = new Date(maintenant.getTime() + AVANCE_REPAS_MS);
  return { apres: new Date(jusqua.getTime() - VALIDITE_MS), jusqua };
}
