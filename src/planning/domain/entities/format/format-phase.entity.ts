/**
 * Association d'une phase à un jour de compétition (format_phase_jours), avec
 * le nombre de tours de poule joués ce jour-là (spec planning-phase-sur-
 * plusieurs-jours, P9). `nbTours` null = répartition automatique.
 */
export type FormatPhaseJour = {
  editionJourId: number;
  nbTours: number | null;
};

export class FormatPhase {
  constructor(
    public readonly id: number,
    public readonly editionId: number,
    public readonly nom: string,
    public readonly ordre: number,
    /** Ids des InscEditionJour associés à cette phase via FormatPhaseJour. */
    public readonly joursIds: number[],
    /** Associations détaillées (avec le nombre de tours saisi), mêmes jours que `joursIds`. */
    public readonly jours: FormatPhaseJour[] = joursIds.map(
      (editionJourId) => ({
        editionJourId,
        nbTours: null,
      }),
    ),
  ) {}
}
