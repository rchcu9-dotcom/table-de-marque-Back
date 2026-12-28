import {
  FINALES_GARDIENS,
  FINALES_JOUEURS,
  type DefinitionFinales,
  type TourFinale,
} from './format';

export type CreneauChallengeJour = { debut: Date; activiteLabel: string };

const normaliser = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Phase d'un libellé d'activité challenge du J2, ou null. Les finales des
 * gardiens se reconnaissent au mot « gardien » (ex. « Challenge – demies
 * vitesse gardiens »).
 */
export function phaseDuLibelle(
  label: string,
  def: DefinitionFinales = FINALES_JOUEURS,
): TourFinale | null {
  const t = normaliser(label);
  if (!t.includes('challenge')) return null;
  if (t.includes('mitraillette')) return null;
  const gardiens = def.discipline === FINALES_GARDIENS.discipline;
  if (t.includes('gardien') !== gardiens) return null;
  if (t.includes('quart')) return def.tours.includes('QF') ? 'QF' : null;
  if (t.includes('demi')) return 'DF';
  if (t.includes('finale')) return 'F';
  return null;
}

/**
 * Horaires des phases tirés de l'agenda (Arch A4) : créneaux d'activité du J2
 * dont le libellé est un challenge et nomme la phase ; début le plus tôt.
 * Les créneaux doivent déjà être restreints au J2. Aucun créneau → null.
 */
export function horairesPhases(
  creneaux: CreneauChallengeJour[],
  def: DefinitionFinales = FINALES_JOUEURS,
): Record<TourFinale, Date | null> {
  const out: Record<TourFinale, Date | null> = { QF: null, DF: null, F: null };
  for (const c of creneaux) {
    const phase = phaseDuLibelle(c.activiteLabel, def);
    if (!phase) continue;
    const actuel = out[phase];
    if (!actuel || c.debut.getTime() < actuel.getTime()) out[phase] = c.debut;
  }
  return out;
}

/** Début le plus tôt des créneaux « Challenge – mitraillette » du J2, ou null. */
export function horaireMitraillette(
  creneaux: CreneauChallengeJour[],
): Date | null {
  const debuts = creneaux
    .filter((c) => {
      const t = normaliser(c.activiteLabel);
      return t.includes('challenge') && t.includes('mitraillette');
    })
    .map((c) => c.debut.getTime());
  return debuts.length > 0 ? new Date(Math.min(...debuts)) : null;
}
