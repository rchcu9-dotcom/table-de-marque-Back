import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import { EquipesDuMatch } from '../../domain/repositories/match-preparation.repository';

/**
 * Vue de la préparation, commune à la réponse HTTP et à l'événement SSE
 * `match-preparation`. `updatedBy` n'est volontairement pas exposé : la vue part
 * aussi sur le flux public /matches/stream.
 */
export type MatchPreparationView = {
  numMatch: number;
  equipe1: { connue: boolean; appeleeAt: string | null };
  equipe2: { connue: boolean; appeleeAt: string | null };
  feuillesVerifiees: boolean;
  arbitresPresents: boolean;
  complete: boolean;
  updatedAt: string | null;
};

export function toPreparationView(
  prep: MatchPreparation,
  equipes: EquipesDuMatch,
): MatchPreparationView {
  return {
    numMatch: prep.numMatch,
    equipe1: {
      connue: equipes.equipeId1 !== null,
      appeleeAt: prep.equipe1AppeleeAt?.toISOString() ?? null,
    },
    equipe2: {
      connue: equipes.equipeId2 !== null,
      appeleeAt: prep.equipe2AppeleeAt?.toISOString() ?? null,
    },
    feuillesVerifiees: prep.feuillesVerifiees,
    arbitresPresents: prep.arbitresPresents,
    complete: prep.complete,
    updatedAt: prep.updatedAt?.toISOString() ?? null,
  };
}
