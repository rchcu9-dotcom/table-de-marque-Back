import type { NatureSaisie } from './atelier-saisie';

/** Délai affiché au front (spec §1.2 « annulable pendant 8 s »). */
export const DELAI_ANNULATION_MS = 8_000;
/** Tolérance de latence réseau : le back refuse au-delà de 15 s. */
export const TOLERANCE_ANNULATION_MS = 7_000;

export type CodeRefusAnnulation =
  | 'ANNULATION_EXPIREE'
  | 'SAISIE_DEPASSEE'
  | 'DEJA_ANNULEE'
  | 'NON_ANNULABLE';

export function annulationPossible(params: {
  saisie: { id: number; nature: NatureSaisie; saisiLe: Date };
  /** Id de la dernière saisie non annulée du couple (joueur, atelier). */
  derniereDuCouple: number | null;
  annulee: boolean;
  maintenant: Date;
}): { ok: true } | { ok: false; code: CodeRefusAnnulation } {
  const { saisie } = params;
  if (saisie.nature !== 'RESULTAT' && saisie.nature !== 'ABSENT') {
    return { ok: false, code: 'NON_ANNULABLE' };
  }
  if (params.annulee) return { ok: false, code: 'DEJA_ANNULEE' };
  const age = params.maintenant.getTime() - saisie.saisiLe.getTime();
  if (age > DELAI_ANNULATION_MS + TOLERANCE_ANNULATION_MS) {
    return { ok: false, code: 'ANNULATION_EXPIREE' };
  }
  if (params.derniereDuCouple !== saisie.id) {
    return { ok: false, code: 'SAISIE_DEPASSEE' };
  }
  return { ok: true };
}
