import type { JournalEvenements } from '@/evenements/domain/evenement-match';
import { MatchLive } from '../entities/match-live.entity';
import { MatchButRepository } from './match-but.repository';
import { MatchLiveRepository } from './match-live.repository';
import { MatchPenaliteRepository } from './match-penalite.repository';

export const TRANSACTION_MATCH = Symbol('TRANSACTION_MATCH');

/** Dépôts et journal liés à la transaction en cours. */
export type ContexteMatch = {
  /** État relu sous verrou : c'est lui qui décide si l'action est permise. */
  live: MatchLive | null;
  matchLive: MatchLiveRepository;
  buts: MatchButRepository;
  penalites: MatchPenaliteRepository;
  /** À appeler en dernière écriture (ADR-009). */
  journal: JournalEvenements;
};

/**
 * Action de la table de marque : l'écriture et son événement sont validés ensemble ou
 * pas du tout, et les actions d'un même match passent l'une après l'autre (ADR-009).
 */
export abstract class TransactionMatch {
  abstract executer<T>(
    numMatch: number,
    travail: (ctx: ContexteMatch) => Promise<T>,
  ): Promise<T>;
}
