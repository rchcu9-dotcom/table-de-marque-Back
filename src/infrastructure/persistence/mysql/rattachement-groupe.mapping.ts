/**
 * Rattachement match ↔ groupe du format de compétition, lu pour GET /matches
 * (ADR-008, spec tournoi-5v5-selon-formule-sportive, Arch A6). Fonctions pures.
 */

export type RattachementRow = {
  num_match: number | bigint;
  groupe_id: number | bigint;
  phase_id: number | bigint;
  code_poule: string | null;
  groupe_nom: string;
  phase_nom: string;
  phase_ordre: number | bigint;
  phase_ordre_max: number | bigint;
};

export type Rattachement = {
  groupeId: number;
  groupeNom: string;
  phaseId: number;
  phaseNom: string;
  codePoule: string | null;
  phase: 'brassage' | 'qualification' | 'finales';
};

/** Même découpage que le générateur (PhaseCompetition) : 1re phase, dernière, sinon qualification. */
export function phaseLegacyDepuisOrdre(
  ordre: number,
  ordreMax: number,
): 'brassage' | 'qualification' | 'finales' {
  if (ordre <= 1) return 'brassage';
  if (ordre >= ordreMax) return 'finales';
  return 'qualification';
}

export function indexerRattachements(
  rows: RattachementRow[] | null | undefined,
): Map<number, Rattachement> {
  const out = new Map<number, Rattachement>();
  for (const r of rows ?? []) {
    const numMatch = Number(r.num_match);
    if (out.has(numMatch)) continue;
    const code = r.code_poule?.trim() || null;
    out.set(numMatch, {
      groupeId: Number(r.groupe_id),
      groupeNom: (r.groupe_nom ?? '').trim(),
      phaseId: Number(r.phase_id),
      phaseNom: (r.phase_nom ?? '').trim(),
      codePoule: code,
      phase: phaseLegacyDepuisOrdre(
        Number(r.phase_ordre),
        Number(r.phase_ordre_max),
      ),
    });
  }
  return out;
}
