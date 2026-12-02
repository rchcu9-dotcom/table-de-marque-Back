import { MatchPreparation } from '../entities/match-preparation.entity';

export const MATCH_PREPARATION_REPOSITORY = Symbol(
  'MATCH_PREPARATION_REPOSITORY',
);

export type EquipesDuMatch = {
  equipeId1: number | null;
  equipeId2: number | null;
};

export abstract class MatchPreparationRepository {
  abstract findByNumMatch(numMatch: number): Promise<MatchPreparation | null>;
  abstract upsert(prep: MatchPreparation): Promise<MatchPreparation>;
  /**
   * Équipes du match dans TA_MATCHS. Un id null signale une place non encore
   * résolue (libellé « 1er Poule A »…). null si le N° n'existe pas.
   */
  abstract findEquipesDuMatch(numMatch: number): Promise<EquipesDuMatch | null>;
}
