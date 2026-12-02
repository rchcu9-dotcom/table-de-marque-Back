import { MatchBut } from '../entities/match-but.entity';

export const MATCH_BUT_REPOSITORY = Symbol('MATCH_BUT_REPOSITORY');

export type CreateMatchButParams = {
  numMatch: number;
  equipeId: number;
  buteurId: number;
  assist1Id?: number | null;
  assist2Id?: number | null;
  tempsJeuSecondes: number;
};

/** Correction d'un but : remplacement complet, l'id et le match sont conservés. */
export type UpdateMatchButParams = Omit<CreateMatchButParams, 'numMatch'>;

export abstract class MatchButRepository {
  abstract create(params: CreateMatchButParams): Promise<MatchBut>;
  abstract update(id: number, params: UpdateMatchButParams): Promise<MatchBut>;
  abstract delete(id: number): Promise<void>;
  abstract findById(id: number): Promise<MatchBut | null>;
  abstract findByNumMatch(numMatch: number): Promise<MatchBut[]>;
}
