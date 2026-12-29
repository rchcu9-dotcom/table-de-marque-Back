import { ConflictException, NotFoundException } from '@nestjs/common';
import { SupprimerPenaliteUseCase } from './supprimer-penalite.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeMatchLive,
  makeMatchLiveRepo,
  makeMatchPenalite,
  makeMatchPenaliteRepo,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';

function makeUseCase(
  etat: MatchLiveEtat | null,
  penalite: ReturnType<typeof makeMatchPenalite> | null = makeMatchPenalite({ id: 8 }),
) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(etat ? makeMatchLive({ etat, score1Cache: 2 }) : null),
  });
  const matchPenaliteRepo = makeMatchPenaliteRepo({ findById: jest.fn().mockResolvedValue(penalite) });
  const streamService = makeStreamService();
  const useCase = new SupprimerPenaliteUseCase(streamService as any, makeTransactionMatch({ matchLive: matchLiveRepo, penalites: matchPenaliteRepo }));
  return { useCase, matchPenaliteRepo, streamService };
}

describe('SupprimerPenaliteUseCase', () => {
  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE])('%s : supprime et émet match-live', async (etat) => {
    const { useCase, matchPenaliteRepo, streamService } = makeUseCase(etat);

    await useCase.execute(1, 8);

    expect(matchPenaliteRepo.delete).toHaveBeenCalledWith(8);
    expect(streamService.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'match-live', numMatch: 1, score1: 2 }),
    );
  });

  it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE])('%s → 409', async (etat) => {
    const { useCase, matchPenaliteRepo } = makeUseCase(etat);
    await expect(useCase.execute(1, 8)).rejects.toThrow(ConflictException);
    expect(matchPenaliteRepo.delete).not.toHaveBeenCalled();
  });

  it('sans MatchLive → 404', async () => {
    const { useCase } = makeUseCase(null);
    await expect(useCase.execute(1, 8)).rejects.toThrow(NotFoundException);
  });

  it('pénalité inconnue ou d’un autre match → 404', async () => {
    for (const p of [null, makeMatchPenalite({ id: 8, numMatch: 3 })]) {
      const { useCase, matchPenaliteRepo } = makeUseCase(MatchLiveEtat.EN_PAUSE, p);
      await expect(useCase.execute(1, 8)).rejects.toThrow(NotFoundException);
      expect(matchPenaliteRepo.delete).not.toHaveBeenCalled();
    }
  });
});
