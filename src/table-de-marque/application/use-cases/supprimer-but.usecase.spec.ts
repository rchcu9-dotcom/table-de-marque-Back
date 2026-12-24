import { ConflictException, NotFoundException } from '@nestjs/common';
import { SupprimerButUseCase } from './supprimer-but.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeMatchBut,
  makeMatchButRepo,
  makeMatchLive,
  makeMatchLiveRepo,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';

function makeUseCase(etat: MatchLiveEtat | null, but: ReturnType<typeof makeMatchBut> | null = makeMatchBut({ id: 42 })) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(etat ? makeMatchLive({ etat }) : null),
    recomputeScore: jest.fn().mockResolvedValue(makeMatchLive({ etat: MatchLiveEtat.EN_PAUSE, score1Cache: 1 })),
  });
  const matchButRepo = makeMatchButRepo({ findById: jest.fn().mockResolvedValue(but) });
  const streamService = makeStreamService();
  const useCase = new SupprimerButUseCase(streamService as any, makeTransactionMatch({ matchLive: matchLiveRepo, buts: matchButRepo }));
  return { useCase, matchLiveRepo, matchButRepo, streamService };
}

describe('SupprimerButUseCase', () => {
  it.each([MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE])(
    '%s : supprime, recalcule le score et émet match-live',
    async (etat) => {
      const { useCase, matchButRepo, matchLiveRepo, streamService } = makeUseCase(etat);

      const result = await useCase.execute(1, 42);

      expect(matchButRepo.delete).toHaveBeenCalledWith(42);
      expect(matchLiveRepo.recomputeScore).toHaveBeenCalledWith(1);
      expect(result.score1Cache).toBe(1);
      expect(streamService.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'match-live', numMatch: 1, score1: 1 }),
      );
    },
  );

  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.ANNONCE, MatchLiveEtat.PLANIFIE])(
    '%s → 409 (plus de suppression chrono en marche)',
    async (etat) => {
      const { useCase, matchButRepo } = makeUseCase(etat);
      await expect(useCase.execute(1, 42)).rejects.toThrow(ConflictException);
      expect(matchButRepo.delete).not.toHaveBeenCalled();
    },
  );

  it('sans MatchLive → 404', async () => {
    const { useCase } = makeUseCase(null);
    await expect(useCase.execute(1, 42)).rejects.toThrow(NotFoundException);
  });

  it('but inconnu ou d’un autre match → 404, rien n’est supprimé', async () => {
    for (const but of [null, makeMatchBut({ id: 42, numMatch: 7 })]) {
      const { useCase, matchButRepo } = makeUseCase(MatchLiveEtat.EN_PAUSE, but);
      await expect(useCase.execute(1, 42)).rejects.toThrow(NotFoundException);
      expect(matchButRepo.delete).not.toHaveBeenCalled();
    }
  });
});
