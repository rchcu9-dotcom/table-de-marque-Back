import { ConflictException } from '@nestjs/common';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';

/**
 * États où la saisie d'un événement (ajout, correction, suppression d'un but ou d'une
 * pénalité) est permise : match démarré, chrono en marche (EN_COURS) ou arrêté (EN_PAUSE),
 * ou match terminé non validé (TERMINE). Règle unique côté back
 * (spec tdm-saisie-chrono-en-marche-et-couleurs-statut §2.1) ; miroir front :
 * `saisieAutorisee` (front/src/utils/saisie.ts).
 */
export const ETATS_SAISIE: readonly MatchLiveEtat[] = [
  MatchLiveEtat.EN_COURS,
  MatchLiveEtat.EN_PAUSE,
  MatchLiveEtat.TERMINE,
];

export function saisieAutorisee(etat: MatchLiveEtat): boolean {
  return ETATS_SAISIE.includes(etat);
}

/** 409 si la saisie n'est pas permise dans cet état. */
export function assertSaisieAutorisee(etat: MatchLiveEtat): void {
  if (saisieAutorisee(etat)) return;
  throw new ConflictException(
    `Saisie impossible : le match est en état '${etat}'.`,
  );
}
