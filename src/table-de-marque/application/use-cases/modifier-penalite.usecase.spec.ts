import { ConflictException, NotFoundException } from '@nestjs/common';
import { ModifierPenaliteUseCase } from './modifier-penalite.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeControleService,
  makeMatchLive,
  makeMatchLiveRepo,
  makeMatchPenalite,
  makeMatchPenaliteRepo,
  makeReglesService,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';
import { ModifierPenaliteDto } from '../dto/modifier-penalite.dto';

const DTO: ModifierPenaliteDto = {
  equipeId: 10,
  joueurId: 105,
  typePenaliteCode: 'majeure',
  tempsJeuDebut: 400,
};

function makeUseCase(etat = MatchLiveEtat.EN_PAUSE, penalite: ReturnType<typeof makeMatchPenalite> | null = makeMatchPenalite({ id: 8 })) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(makeMatchLive({ etat })),
  });
  const matchPenaliteRepo = makeMatchPenaliteRepo({
    findById: jest.fn().mockResolvedValue(penalite),
    update: jest.fn().mockImplementation((id: number, p: object) => Promise.resolve({ ...penalite, ...p, id })),
  });
  const streamService = makeStreamService();
  const controle = makeControleService();
  const useCase = new ModifierPenaliteUseCase(
    matchLiveRepo as any,
    matchPenaliteRepo as any,
    streamService as any,
    makeReglesService() as any,
    controle as any,
    makeTransactionMatch({ matchLive: matchLiveRepo, penalites: matchPenaliteRepo }),
  );
  return { useCase, matchPenaliteRepo, streamService, controle };
}

describe('ModifierPenaliteUseCase', () => {
  it('même id, durée par défaut du nouveau type (majeure 300 s), contrôle puis émission match-live', async () => {
    const { useCase, matchPenaliteRepo, streamService, controle } = makeUseCase();

    const result = await useCase.execute(1, 8, DTO);

    const attendu = { equipeId: 10, joueurId: 105, typePenaliteCode: 'majeure', dureeSecondes: 300, tempsJeuDebut: 400 };
    expect(controle.verifierPenalite).toHaveBeenCalledWith(1, attendu, expect.anything());
    expect(matchPenaliteRepo.update).toHaveBeenCalledWith(8, attendu);
    expect(matchPenaliteRepo.create).not.toHaveBeenCalled();
    expect(result.id).toBe(8);
    expect(streamService.emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'match-live', numMatch: 1 }));
  });

  it('durée saisie conservée', async () => {
    const { useCase, matchPenaliteRepo } = makeUseCase();
    await useCase.execute(1, 8, { ...DTO, dureeSecondes: 150 });
    expect(matchPenaliteRepo.update).toHaveBeenCalledWith(8, expect.objectContaining({ dureeSecondes: 150 }));
  });

  it('EN_COURS : correction autorisée', async () => {
    const { useCase, matchPenaliteRepo } = makeUseCase(MatchLiveEtat.EN_COURS);
    await useCase.execute(1, 8, DTO);
    expect(matchPenaliteRepo.update).toHaveBeenCalled();
  });

  it.each([MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE])('%s → 409', async (etat) => {
    const { useCase, matchPenaliteRepo } = makeUseCase(etat);
    await expect(useCase.execute(1, 8, DTO)).rejects.toThrow(ConflictException);
    expect(matchPenaliteRepo.update).not.toHaveBeenCalled();
  });

  it('pénalité inconnue ou d’un autre match → 404', async () => {
    for (const p of [null, makeMatchPenalite({ id: 8, numMatch: 9 })]) {
      const { useCase, matchPenaliteRepo } = makeUseCase(MatchLiveEtat.EN_PAUSE, p);
      await expect(useCase.execute(1, 8, DTO)).rejects.toThrow(NotFoundException);
      expect(matchPenaliteRepo.update).not.toHaveBeenCalled();
    }
  });
});
