import { MatchPreparation } from '../../../domain/entities/match-preparation.entity';
import { EquipesDuMatch } from '../../../domain/repositories/match-preparation.repository';

export const APPEL_AT = new Date('2026-11-21T09:30:00.000Z');
export const MAJ_AT = new Date('2026-11-21T09:31:00.000Z');

export function makeMatchPreparation(
  overrides: Partial<{
    numMatch: number;
    equipe1AppeleeAt: Date | null;
    equipe2AppeleeAt: Date | null;
    feuillesVerifiees: boolean;
    arbitresPresents: boolean;
    updatedBy: number | null;
    updatedAt: Date | null;
  }> = {},
): MatchPreparation {
  return new MatchPreparation(
    overrides.numMatch ?? 29,
    overrides.equipe1AppeleeAt ?? null,
    overrides.equipe2AppeleeAt ?? null,
    overrides.feuillesVerifiees ?? false,
    overrides.arbitresPresents ?? false,
    overrides.updatedBy ?? null,
    'updatedAt' in overrides ? (overrides.updatedAt ?? null) : MAJ_AT,
  );
}

export const EQUIPES_CONNUES: EquipesDuMatch = { equipeId1: 10, equipeId2: 20 };

export function makeMatchPreparationRepo(
  overrides: Partial<{
    findByNumMatch: jest.Mock;
    upsert: jest.Mock;
    findEquipesDuMatch: jest.Mock;
  }> = {},
) {
  return {
    findByNumMatch:
      overrides.findByNumMatch ?? jest.fn().mockResolvedValue(null),
    upsert:
      overrides.upsert ??
      jest.fn().mockImplementation((p: MatchPreparation) => Promise.resolve(p)),
    findEquipesDuMatch:
      overrides.findEquipesDuMatch ??
      jest.fn().mockResolvedValue(EQUIPES_CONNUES),
  };
}
