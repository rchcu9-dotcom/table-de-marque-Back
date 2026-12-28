import {
  COLONNES_TA,
  estAtelierGardien,
  type AtelierSaisie,
  type NatureSaisie,
} from './atelier-saisie';
import { formatTempsTa } from './temps-ta';

/** Valeurs « non saisi » des colonnes ta_joueurs (convention de remise à zéro). */
const VIDES_CHAMP: Record<string, unknown> = {
  timeVitesse: 0,
  tempsVitesse: formatTempsTa(0),
  tir1: null,
  tir2: null,
  tir3: null,
  timeSlalom: 0,
  tempsSlalom: formatTempsTa(0),
  nbPortes: 0,
  gardienNbBut: null,
};

const COLONNES_PAR_ATELIER: Record<string, string[]> = {
  vitesse: ['timeVitesse', 'tempsVitesse'],
  tir: ['tir1', 'tir2', 'tir3'],
  glisse: ['timeSlalom', 'tempsSlalom', 'nbPortes'],
  gardien_mitraillette: ['gardienNbBut'],
};

/**
 * Colonnes ta_joueurs à restaurer quand on annule une saisie.
 *
 * - ABSENT : rien à restaurer (aucun résultat n'a été écrit) ; l'annulation
 *   fait simplement réapparaître la saisie précédente du couple.
 * - RESULTAT d'un atelier de champ ou de la mitraillette : instantané `avant` stocké dans
 *   details_json ; à défaut, valeurs « non saisi ».
 * - RESULTAT gardien (feature 2, écrit sans instantané) : temps du RESULTAT
 *   précédent non annulé du couple, sinon valeurs « non saisi ».
 */
export function colonnesARestaurer(params: {
  atelier: AtelierSaisie;
  nature: NatureSaisie;
  details: Record<string, unknown> | null;
  tempsPrecedentMs: number | null;
}): Record<string, unknown> | null {
  if (params.nature !== 'RESULTAT') return null;
  if (estAtelierGardien(params.atelier)) {
    const { time, temps } = COLONNES_TA[params.atelier];
    const ms = params.tempsPrecedentMs ?? 0;
    return { [time]: ms, [temps]: formatTempsTa(ms) };
  }
  const colonnes = COLONNES_PAR_ATELIER[params.atelier] ?? [];
  const avant = params.details?.avant;
  const instantane =
    avant && typeof avant === 'object'
      ? (avant as Record<string, unknown>)
      : {};
  return Object.fromEntries(
    colonnes.map((c) => [c, c in instantane ? instantane[c] : VIDES_CHAMP[c]]),
  );
}
