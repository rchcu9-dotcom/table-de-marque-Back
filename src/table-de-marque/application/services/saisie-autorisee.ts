import { ConflictException } from '@nestjs/common';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';

/**
 * États où la saisie d'un événement (ajout, correction, suppression d'un but ou d'une
 * pénalité) est permise : chrono arrêté (EN_PAUSE) ou match terminé non validé (TERMINE).
 * Règle unique côté back (spec tdm-saisie-ergonomique-et-controles §2.1) ; miroir front :
 * `saisieAutorisee` (front/src/utils/saisie.ts). La feature 4 (VALIDE) n'ajoutera rien ici.
 */
export const ETATS_SAISIE: readonly MatchLiveEtat[] = [
  MatchLiveEtat.EN_PAUSE,
  MatchLiveEtat.TERMINE,
];

export const MESSAGE_SAISIE_CHRONO =
  'Chrono en marche : arrête-le pour saisir un but ou une pénalité.';

export function saisieAutorisee(etat: MatchLiveEtat): boolean {
  return ETATS_SAISIE.includes(etat);
}

/** 409 si la saisie n'est pas permise dans cet état. */
export function assertSaisieAutorisee(etat: MatchLiveEtat): void {
  if (saisieAutorisee(etat)) return;
  throw new ConflictException(
    etat === MatchLiveEtat.EN_COURS
      ? MESSAGE_SAISIE_CHRONO
      : `Saisie impossible : le match est en état '${etat}'.`,
  );
}
