import { MatchTypePenalite } from '../entities/match-type-penalite.entity';

export const MATCH_TYPE_PENALITE_REPOSITORY = Symbol(
  'MATCH_TYPE_PENALITE_REPOSITORY',
);

export abstract class MatchTypePenaliteRepository {
  /** Types actifs, durée par défaut du type (sans réglage d'édition). */
  abstract findAll(): Promise<MatchTypePenalite[]>;
  abstract findByCode(code: string): Promise<MatchTypePenalite | null>;
  /**
   * Types actifs avec la durée par défaut de l'édition (`match_types_penalite_edition`),
   * à défaut celle du type. `editionId` null : défauts des types.
   */
  abstract findAllPourEdition(
    editionId: number | null,
  ): Promise<MatchTypePenalite[]>;
}
