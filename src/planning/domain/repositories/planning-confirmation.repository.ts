export const PLANNING_CONFIRMATION_REPOSITORY = Symbol(
  'PLANNING_CONFIRMATION_REPOSITORY',
);

/** Dernière confirmation de planning d'une édition (check-list de clôture, spec cloture-2). */
export type DerniereConfirmation = {
  confirmedAt: Date;
  nbMatchsCrees: number;
  forcageEquipesFictives: boolean;
};

export abstract class PlanningConfirmationRepository {
  abstract record(data: {
    editionId: number;
    nbMatchsCrees: number;
    nbActivitesCrees: number;
    forcageEquipesFictives: boolean;
  }): Promise<{ id: number } | void>; // id de la confirmation (journal de bascule, B11)
  abstract derniere(editionId: number): Promise<DerniereConfirmation | null>;
}
