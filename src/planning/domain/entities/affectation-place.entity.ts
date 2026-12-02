/** Affectation d'une équipe à une place ALIAS de la Phase 1. */
export type AffectationPlace =
  | { placeId: number; type: 'REFERENTIEL'; equipeRefId: number }
  | { placeId: number; type: 'LIBRE'; equipeLibelle: string };
