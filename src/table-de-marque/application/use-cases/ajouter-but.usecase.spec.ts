import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AjouterButUseCase } from './ajouter-but.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeControleService,
  makeMatchButRepo,
  makeMatchLive,
  makeMatchLiveRepo,
  makeReglesMatch,
  makeReglesService,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';
import { AjouterButDto } from '../dto/ajouter-but.dto';

const DTO: AjouterButDto = {
  equipeId: 10,
  buteurId: 101,
  assist1Id: 102,
  tempsJeuSecondes: 300,
};

function makeUseCase(
  etat: MatchLiveEtat | null = MatchLiveEtat.EN_PAUSE,
  controle = makeControleService(),
) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(etat ? makeMatchLive({ etat }) : null),
    recomputeScore: jest
      .fn()
      .mockResolvedValue(makeMatchLive({ etat: MatchLiveEtat.EN_PAUSE, score1Cache: 2, score2Cache: 1 })),
  });
  const matchButRepo = makeMatchButRepo();
  const streamService = makeStreamService();
  const regles = makeReglesService();
  const journal = { enregistrer: jest.fn().mockResolvedValue(undefined) };
  const notifier = { signaler: jest.fn() };
  const useCase = new AjouterButUseCase(
    matchLiveRepo as any,
    streamService as any,
    regles as any,
    controle as any,
    makeTransactionMatch({ matchLive: matchLiveRepo, buts: matchButRepo, journal }),
    notifier,
  );
  return { useCase, matchLiveRepo, matchButRepo, streamService, regles, controle, notifier, journal };
}

describe('AjouterButUseCase', () => {
  it('EN_PAUSE : contrôle, crée le but, recalcule le score depuis le journal et émet match-live', async () => {
    const { useCase, matchButRepo, matchLiveRepo, streamService, controle, regles } = makeUseCase();

    const result = await useCase.execute(1, DTO);

    expect(regles.getRegles).toHaveBeenCalledWith(1);
    expect(controle.verifierBut).toHaveBeenCalledWith(1, DTO, makeReglesMatch());
    expect(matchButRepo.create).toHaveBeenCalledWith({
      numMatch: 1,
      equipeId: 10,
      buteurId: 101,
      assist1Id: 102,
      assist2Id: null,
      tempsJeuSecondes: 300,
    });
    expect(matchLiveRepo.recomputeScore).toHaveBeenCalledWith(1);
    expect(result.score1Cache).toBe(2);
    expect(streamService.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'match-live', numMatch: 1, score1: 2, score2: 1 }),
    );
  });

  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.TERMINE])('%s : saisie autorisée', async (etat) => {
    const { useCase, matchButRepo } = makeUseCase(etat);
    await useCase.execute(1, DTO);
    expect(matchButRepo.create).toHaveBeenCalled();
  });

  it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE])(
    '%s → 409, rien n’est contrôlé, écrit ni notifié',
    async (etat) => {
      const { useCase, matchButRepo, controle, notifier } = makeUseCase(etat);
      await expect(useCase.execute(1, DTO)).rejects.toThrow(ConflictException);
      expect(controle.verifierBut).not.toHaveBeenCalled();
      expect(matchButRepo.create).not.toHaveBeenCalled();
      expect(notifier.signaler).not.toHaveBeenCalled();
    },
  );

  it('sans MatchLive → 404', async () => {
    const { useCase } = makeUseCase(null);
    await expect(useCase.execute(99, DTO)).rejects.toThrow(NotFoundException);
  });

  it('contrôle bloquant (422) : le but n’est pas créé et rien n’est émis', async () => {
    const controle = makeControleService({
      verifierBut: jest.fn().mockRejectedValue(new UnprocessableEntityException({ code: 'JOUEUR_HORS_FEUILLE' })),
    });
    const { useCase, matchButRepo, streamService, notifier } = makeUseCase(MatchLiveEtat.EN_PAUSE, controle);

    await expect(useCase.execute(1, DTO)).rejects.toThrow(UnprocessableEntityException);
    expect(matchButRepo.create).not.toHaveBeenCalled();
    expect(streamService.emit).not.toHaveBeenCalled();
    expect(notifier.signaler).not.toHaveBeenCalled();
  });

  describe('notification du but', () => {
    it('signalée une fois, après la dernière écriture', async () => {
      const { useCase, matchButRepo, notifier, journal } = makeUseCase();
      matchButRepo.create.mockResolvedValue({ ...DTO, id: 87, numMatch: 1 });
      await useCase.execute(1, DTO);
      expect(notifier.signaler.mock.calls).toEqual([[{ butId: 87, numMatch: 1, ajouteAt: expect.any(Date) }]]);
      expect(journal.enregistrer.mock.invocationCallOrder[0]).toBeLessThan(notifier.signaler.mock.invocationCallOrder[0]);
    });

    it('jamais si l’enregistrement échoue', async () => {
      const { useCase, notifier, journal } = makeUseCase();
      journal.enregistrer.mockRejectedValue(new Error('panne'));
      await expect(useCase.execute(1, DTO)).rejects.toThrow('panne');
      expect(notifier.signaler).not.toHaveBeenCalled();
    });

    it('même si la diffusion échoue', async () => {
      const { useCase, notifier, streamService } = makeUseCase();
      streamService.emit.mockImplementation(() => {
        throw new Error('diffusion');
      });
      await useCase.execute(1, DTO).catch(() => undefined);
      expect(notifier.signaler).toHaveBeenCalledTimes(1);
    });
  });
});
