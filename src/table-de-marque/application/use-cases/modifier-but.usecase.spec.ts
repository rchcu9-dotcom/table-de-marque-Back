import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ModifierButUseCase } from './modifier-but.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeControleService,
  makeMatchBut,
  makeMatchButRepo,
  makeMatchLive,
  makeMatchLiveRepo,
  makeReglesService,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';
import { ModifierButDto } from '../dto/modifier-but.dto';

const DTO: ModifierButDto = {
  equipeId: 10,
  buteurId: 777,
  assist1Id: null,
  assist2Id: null,
  tempsJeuSecondes: 125,
};

function makeUseCase(
  opts: {
    etat?: MatchLiveEtat;
    but?: ReturnType<typeof makeMatchBut> | null;
    controle?: ReturnType<typeof makeControleService>;
  } = {},
) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(makeMatchLive({ etat: opts.etat ?? MatchLiveEtat.EN_PAUSE })),
    recomputeScore: jest
      .fn()
      .mockResolvedValue(makeMatchLive({ etat: MatchLiveEtat.EN_PAUSE, score1Cache: 1, score2Cache: 3 })),
  });
  const but = opts.but === undefined ? makeMatchBut({ id: 42, numMatch: 1, buteurId: 100 }) : opts.but;
  const matchButRepo = makeMatchButRepo({
    findById: jest.fn().mockResolvedValue(but),
    update: jest.fn().mockImplementation((id: number, p: object) => Promise.resolve({ ...but, ...p, id })),
  });
  const streamService = makeStreamService();
  const controle = opts.controle ?? makeControleService();
  const useCase = new ModifierButUseCase(
    matchLiveRepo as any,
    matchButRepo as any,
    streamService as any,
    makeReglesService() as any,
    controle as any,
    makeTransactionMatch({ matchLive: matchLiveRepo, buts: matchButRepo }),
  );
  return { useCase, matchLiveRepo, matchButRepo, streamService, controle };
}

describe('ModifierButUseCase', () => {
  it('critère 3 : modifie le buteur en conservant l’id, recalcule le score et émet match-live', async () => {
    const { useCase, matchButRepo, matchLiveRepo, streamService } = makeUseCase();

    const result = await useCase.execute(1, 42, DTO);

    expect(matchButRepo.update).toHaveBeenCalledWith(42, {
      equipeId: 10,
      buteurId: 777,
      assist1Id: null,
      assist2Id: null,
      tempsJeuSecondes: 125,
    });
    expect(matchButRepo.create).not.toHaveBeenCalled();
    expect(matchButRepo.delete).not.toHaveBeenCalled();
    expect(matchLiveRepo.recomputeScore).toHaveBeenCalledWith(1);
    expect(streamService.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'match-live', numMatch: 1, score1: 1, score2: 3 }),
    );
    expect(result.score2Cache).toBe(3);
  });

  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.TERMINE])('%s : correction autorisée', async (etat) => {
    const { useCase, matchButRepo } = makeUseCase({ etat });
    await useCase.execute(1, 42, DTO);
    expect(matchButRepo.update).toHaveBeenCalled();
  });

  it.each([MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE])('%s → 409, sans lecture du but ni écriture', async (etat) => {
    const { useCase, matchButRepo } = makeUseCase({ etat });
    await expect(useCase.execute(1, 42, DTO)).rejects.toThrow(ConflictException);
    expect(matchButRepo.findById).not.toHaveBeenCalled();
    expect(matchButRepo.update).not.toHaveBeenCalled();
  });

  it('but inconnu → 404', async () => {
    const { useCase, matchButRepo } = makeUseCase({ but: null });
    await expect(useCase.execute(1, 42, DTO)).rejects.toThrow(NotFoundException);
    expect(matchButRepo.update).not.toHaveBeenCalled();
  });

  it('but d’un autre match → 404', async () => {
    const { useCase, matchButRepo } = makeUseCase({ but: makeMatchBut({ id: 42, numMatch: 2 }) });
    await expect(useCase.execute(1, 42, DTO)).rejects.toThrow(NotFoundException);
    expect(matchButRepo.update).not.toHaveBeenCalled();
  });

  it('contrôle bloquant → 422, pas de mise à jour ni d’émission', async () => {
    const controle = makeControleService({
      verifierBut: jest.fn().mockRejectedValue(new UnprocessableEntityException({ code: 'PASSEUR_EGAL_BUTEUR' })),
    });
    const { useCase, matchButRepo, streamService } = makeUseCase({ controle });
    await expect(useCase.execute(1, 42, DTO)).rejects.toThrow(UnprocessableEntityException);
    expect(matchButRepo.update).not.toHaveBeenCalled();
    expect(streamService.emit).not.toHaveBeenCalled();
  });
});
