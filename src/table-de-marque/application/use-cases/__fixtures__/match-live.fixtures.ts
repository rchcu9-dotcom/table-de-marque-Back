import { MatchLive } from '../../../domain/entities/match-live.entity';
import { MatchBut } from '../../../domain/entities/match-but.entity';
import { MatchPenalite } from '../../../domain/entities/match-penalite.entity';
import type {
  ContexteMatch,
  TransactionMatch,
} from '../../../domain/repositories/transaction-match';
import { MatchLiveEtat } from '../../../domain/enums/match-live-etat.enum';

export const NOW = new Date('2026-09-04T10:00:00.000Z');

export function makeMatchLive(
  overrides: Partial<{
    numMatch: number;
    etat: MatchLiveEtat;
    tempsEcouleSecondes: number;
    chronoEnCours: boolean;
    chronoDerniereMajAt: Date | null;
    score1Cache: number;
    score2Cache: number;
  }> = {},
): MatchLive {
  return new MatchLive(
    overrides.numMatch ?? 1,
    overrides.etat ?? MatchLiveEtat.PLANIFIE,
    overrides.tempsEcouleSecondes ?? 0,
    overrides.chronoEnCours ?? false,
    overrides.chronoDerniereMajAt ?? null,
    overrides.score1Cache ?? 0,
    overrides.score2Cache ?? 0,
    NOW,
    NOW,
  );
}

export function makeMatchBut(
  overrides: Partial<{
    id: number;
    numMatch: number;
    equipeId: number;
    buteurId: number;
    assist1Id: number | null;
    assist2Id: number | null;
    tempsJeuSecondes: number;
  }> = {},
): MatchBut {
  return new MatchBut(
    overrides.id ?? 1,
    overrides.numMatch ?? 1,
    overrides.equipeId ?? 10,
    overrides.buteurId ?? 100,
    overrides.assist1Id ?? null,
    overrides.assist2Id ?? null,
    overrides.tempsJeuSecondes ?? 120,
    NOW,
  );
}

export function makeMatchPenalite(
  overrides: Partial<{
    id: number;
    numMatch: number;
    equipeId: number;
    joueurId: number;
    typePenaliteCode: string;
    dureeSecondes: number;
    tempsJeuDebut: number;
  }> = {},
): MatchPenalite {
  return new MatchPenalite(
    overrides.id ?? 1,
    overrides.numMatch ?? 1,
    overrides.equipeId ?? 10,
    overrides.joueurId ?? 100,
    overrides.typePenaliteCode ?? 'MIN2',
    overrides.dureeSecondes ?? 120,
    overrides.tempsJeuDebut ?? 60,
    NOW,
  );
}

export function makeMatchLiveRepo(
  overrides: Partial<{
    findByNumMatch: jest.Mock;
    findAll: jest.Mock;
    upsert: jest.Mock;
    recomputeScore: jest.Mock;
  }> = {},
) {
  return {
    findByNumMatch:
      overrides.findByNumMatch ?? jest.fn().mockResolvedValue(null),
    findAll: overrides.findAll ?? jest.fn().mockResolvedValue([]),
    upsert:
      overrides.upsert ??
      jest.fn().mockImplementation((ml: MatchLive) => Promise.resolve(ml)),
    recomputeScore:
      overrides.recomputeScore ?? jest.fn().mockResolvedValue(makeMatchLive()),
  };
}

export function makeMatchButRepo(
  overrides: Partial<{
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    findById: jest.Mock;
    findByNumMatch: jest.Mock;
  }> = {},
) {
  return {
    update: overrides.update ?? jest.fn().mockResolvedValue(makeMatchBut()),
    findById: overrides.findById ?? jest.fn().mockResolvedValue(makeMatchBut()),
    create: overrides.create ?? jest.fn().mockResolvedValue(makeMatchBut()),
    delete: overrides.delete ?? jest.fn().mockResolvedValue(undefined),
    findByNumMatch: overrides.findByNumMatch ?? jest.fn().mockResolvedValue([]),
  };
}

export function makeMatchPenaliteRepo(
  overrides: Partial<{
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
    findById: jest.Mock;
    findByNumMatch: jest.Mock;
  }> = {},
) {
  return {
    update:
      overrides.update ?? jest.fn().mockResolvedValue(makeMatchPenalite()),
    findById:
      overrides.findById ?? jest.fn().mockResolvedValue(makeMatchPenalite()),
    create:
      overrides.create ?? jest.fn().mockResolvedValue(makeMatchPenalite()),
    delete: overrides.delete ?? jest.fn().mockResolvedValue(undefined),
    findByNumMatch: overrides.findByNumMatch ?? jest.fn().mockResolvedValue([]),
  };
}

export function makeStreamService() {
  return {
    emit: jest.fn(),
  };
}

/** Règles d'un match (feature 3) : 27 min réglementaires, mineure U11 = 60 s. */
export function makeReglesMatch(
  overrides: Partial<{
    numMatch: number;
    tempsReglementaireSecondes: number;
    typesPenalite: {
      code: string;
      libelle: string;
      dureeSecondesDefaut: number;
    }[];
  }> = {},
) {
  return {
    numMatch: overrides.numMatch ?? 1,
    tempsReglementaireSecondes: overrides.tempsReglementaireSecondes ?? 1620,
    typesPenalite: overrides.typesPenalite ?? [
      { code: 'mineure', libelle: 'Mineure', dureeSecondesDefaut: 60 },
      { code: 'majeure', libelle: 'Majeure', dureeSecondesDefaut: 300 },
      { code: 'meconduite', libelle: 'Méconduite', dureeSecondesDefaut: 600 },
    ],
    dureePenaliteMin: 30,
    dureePenaliteMax: 1200,
    dureePenalitePas: 30,
  };
}

export function makeReglesService(regles = makeReglesMatch()) {
  return { getRegles: jest.fn().mockResolvedValue(regles) };
}

/** ControleSaisieService simulé : n'oppose aucun blocage par défaut. */
export function makeControleService(
  overrides: Partial<{
    verifierBut: jest.Mock;
    verifierPenalite: jest.Mock;
  }> = {},
) {
  return {
    verifierBut:
      overrides.verifierBut ?? jest.fn().mockResolvedValue(undefined),
    verifierPenalite:
      overrides.verifierPenalite ?? jest.fn().mockResolvedValue(undefined),
  };
}

/** TransactionMatch simulée : exécute le travail sur les dépôts donnés, sans rollback. */
export function makeTransactionMatch(depots: {
  matchLive: ReturnType<typeof makeMatchLiveRepo>;
  buts?: ReturnType<typeof makeMatchButRepo>;
  penalites?: ReturnType<typeof makeMatchPenaliteRepo>;
  journal?: { enregistrer: jest.Mock };
}): TransactionMatch {
  const matchLive = depots.matchLive;
  return {
    executer: async (numMatch, travail) =>
      travail({
        live: (await matchLive.findByNumMatch(numMatch)) as MatchLive | null,
        matchLive,
        buts: depots.buts ?? makeMatchButRepo(),
        penalites: depots.penalites ?? makeMatchPenaliteRepo(),
        journal: depots.journal ?? {
          enregistrer: jest.fn().mockResolvedValue(undefined),
        },
      } as ContexteMatch),
  };
}
