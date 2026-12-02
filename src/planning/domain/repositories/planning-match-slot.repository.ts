import type { Prisma } from '@prisma/client';
import {
  PlanningMatchSlot,
  PlanningMatchSlotDraft,
} from '../entities/planning-match-slot.entity';

export const PLANNING_MATCH_SLOT_REPOSITORY = Symbol(
  'PLANNING_MATCH_SLOT_REPOSITORY',
);

/**
 * Bookkeeping des placeholders de planning (`planning_match_slots`) —
 * distinct de `PlanningMatchWriter` : ce dépôt ne touche jamais `TA_MATCHS`
 * (invariant D11 réservé à `PlanningMatchWriter`), uniquement la table
 * additive propre au domaine planning.
 */
export abstract class PlanningMatchSlotRepository {
  abstract createMany(slots: PlanningMatchSlotDraft[]): Promise<void>;
  abstract findAllByEdition(editionId: number): Promise<PlanningMatchSlot[]>;
  abstract findNonResolusParPoule(
    editionId: number,
    pouleCode: string,
  ): Promise<PlanningMatchSlot[]>;
  abstract findByNumMatchSource(
    numMatchSource: number,
  ): Promise<PlanningMatchSlot[]>;
  /** Tous les slots (résolus ou non) dont le vainqueur / perdant vient de ce match. */
  abstract findTousParNumMatchSource(
    numMatchSource: number,
  ): Promise<PlanningMatchSlot[]>;
  /** Tous les slots (résolus ou non) de rang d'une poule. */
  abstract findByPoule(
    editionId: number,
    pouleCode: string,
  ): Promise<PlanningMatchSlot[]>;
  /** Dé-résolution (réouverture d'un résultat) : remet le slot en attente. */
  abstract marquerNonResolu(
    id: number,
    tx?: Prisma.TransactionClient,
  ): Promise<void>;
  abstract findById(id: number): Promise<PlanningMatchSlot | null>;
  abstract marquerResolu(
    id: number,
    equipeIdResolu: number,
    equipeNomResolu: string,
    resoluManuellement: boolean,
  ): Promise<PlanningMatchSlot>;
}
