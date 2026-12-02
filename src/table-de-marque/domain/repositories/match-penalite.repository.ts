import { MatchPenalite } from '../entities/match-penalite.entity';

export const MATCH_PENALITE_REPOSITORY = Symbol('MATCH_PENALITE_REPOSITORY');

export type CreateMatchPenaliteParams = {
  numMatch: number;
  equipeId: number;
  joueurId: number;
  typePenaliteCode: string;
  dureeSecondes: number;
  tempsJeuDebut: number;
};

/** Correction d'une pénalité : remplacement complet, l'id et le match sont conservés. */
export type UpdateMatchPenaliteParams = Omit<
  CreateMatchPenaliteParams,
  'numMatch'
>;

export abstract class MatchPenaliteRepository {
  abstract create(params: CreateMatchPenaliteParams): Promise<MatchPenalite>;
  abstract update(
    id: number,
    params: UpdateMatchPenaliteParams,
  ): Promise<MatchPenalite>;
  abstract delete(id: number): Promise<void>;
  abstract findById(id: number): Promise<MatchPenalite | null>;
  abstract findByNumMatch(numMatch: number): Promise<MatchPenalite[]>;
}
