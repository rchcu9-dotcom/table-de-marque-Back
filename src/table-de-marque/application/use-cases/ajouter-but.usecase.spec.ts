import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AjouterButUseCase } from './ajouter-but.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { MESSAGE_SAISIE_CHRONO } from '../services/saisie-autorisee';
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
  const useCase = new AjouterButUseCase(
    matchLiveRepo as any,
    streamService as any,
    regles as any,
    controle as any,
    makeTransactionMatch({ matchLive: matchLiveRepo, buts: matchButRepo }),
  );
  return { useCase, matchLiveRepo, matchButRepo, streamService, regles, controle };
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

  it('TERMINE (non validé) : saisie autorisée', async () => {
    const { useCase, matchButRepo } = makeUseCase(MatchLiveEtat.TERMINE);
    await useCase.execute(1, DTO);
    expect(matchButRepo.create).toHaveBeenCalled();
  });

  it('critère 1 : EN_COURS → 409 avec le message « Chrono en marche », rien n’est écrit', async () => {
    const { useCase, matchButRepo, controle } = makeUseCase(MatchLiveEtat.EN_COURS);

    const erreur = await useCase.execute(1, DTO).catch((e) => e);

    expect(erreur).toBeInstanceOf(ConflictException);
    expect(erreur.message).toBe(MESSAGE_SAISIE_CHRONO);
    expect(controle.verifierBut).not.toHaveBeenCalled();
    expect(matchButRepo.create).not.toHaveBeenCalled();
  });

  it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE])('%s → 409', async (etat) => {
    const { useCase } = makeUseCase(etat);
    await expect(useCase.execute(1, DTO)).rejects.toThrow(ConflictException);
  });

  it('sans MatchLive → 404', async () => {
    const { useCase } = makeUseCase(null);
    await expect(useCase.execute(99, DTO)).rejects.toThrow(NotFoundException);
  });

  it('contrôle bloquant (422) : le but n’est pas créé et rien n’est émis', async () => {
    const controle = makeControleService({
      verifierBut: jest.fn().mockRejectedValue(new UnprocessableEntityException({ code: 'JOUEUR_HORS_FEUILLE' })),
    });
    const { useCase, matchButRepo, streamService } = makeUseCase(MatchLiveEtat.EN_PAUSE, controle);

    await expect(useCase.execute(1, DTO)).rejects.toThrow(UnprocessableEntityException);
    expect(matchButRepo.create).not.toHaveBeenCalled();
    expect(streamService.emit).not.toHaveBeenCalled();
  });
});
