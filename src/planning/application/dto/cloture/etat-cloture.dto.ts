import { EtatCloture } from '../../../domain/cloture/evaluer-cloture';

/** Réponse de GET /inscription/editions/:id/cloture, et de publier / dépublier (spec cloture-2 §4). */
export type EtatClotureDto = EtatCloture & {
  editionId: number;
  etape: string;
  affichagePlanningPublic: boolean;
};
