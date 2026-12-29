import {
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AjouterPenaliteUseCase, saisiePenaliteAvecDuree } from './ajouter-penalite.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  makeControleService,
  makeMatchLive,
  makeMatchLiveRepo,
  makeMatchPenalite,
  makeMatchPenaliteRepo,
  makeReglesMatch,
  makeReglesService,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';
import { AjouterPenaliteDto } from '../dto/ajouter-penalite.dto';

const DTO: AjouterPenaliteDto = {
  equipeId: 10,
  joueurId: 101,
  typePenaliteCode: 'mineure',
  tempsJeuDebut: 240,
};

function makeUseCase(
  etat: MatchLiveEtat | null = MatchLiveEtat.EN_PAUSE,
  controle = makeControleService(),
) {
  const matchLiveRepo = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(etat ? makeMatchLive({ etat, score1Cache: 1 }) : null),
  });
  const matchPenaliteRepo = makeMatchPenaliteRepo({
    create: jest.fn().mockResolvedValue(makeMatchPenalite({ dureeSecondes: 60 })),
  });
  const streamService = makeStreamService();
  const useCase = new AjouterPenaliteUseCase(
    matchLiveRepo as any,
    streamService as any,
    makeReglesService() as any,
    controle as any,
    makeTransactionMatch({ matchLive: matchLiveRepo, penalites: matchPenaliteRepo }),
  );
  return { useCase, matchPenaliteRepo, streamService, controle };
}

describe('saisiePenaliteAvecDuree', () => {
  const regles = makeReglesMatch();

  it('durée saisie : conservée', () => {
    expect(saisiePenaliteAvecDuree({ ...DTO, dureeSecondes: 90 }, regles).dureeSecondes).toBe(90);
  });

  it.each([
    ['mineure', 60],
    ['majeure', 300],
    ['meconduite', 600],
  ])('durée absente, type %s → défaut de l’édition (%i s)', (code, attendu) => {
    expect(saisiePenaliteAvecDuree({ ...DTO, typePenaliteCode: code }, regles).dureeSecondes).toBe(attendu);
  });

  it('type inconnu sans durée → 0 (refusé ensuite par le contrôle)', () => {
    expect(saisiePenaliteAvecDuree({ ...DTO, typePenaliteCode: 'xxx' }, regles).dureeSecondes).toBe(0);
  });
});

describe('AjouterPenaliteUseCase', () => {
  it('critère 2 : mineure sans durée (édition U11) → créée à 60 s', async () => {
    const { useCase, matchPenaliteRepo, controle } = makeUseCase();

    const result = await useCase.execute(1, DTO);

    const attendu = {
      equipeId: 10,
      joueurId: 101,
      typePenaliteCode: 'mineure',
      dureeSecondes: 60,
      tempsJeuDebut: 240,
    };
    expect(controle.verifierPenalite).toHaveBeenCalledWith(1, attendu, makeReglesMatch());
    expect(matchPenaliteRepo.create).toHaveBeenCalledWith({ numMatch: 1, ...attendu });
    expect(result.dureeSecondes).toBe(60);
  });

  it('durée libre 1,5 min transmise telle quelle', async () => {
    const { useCase, matchPenaliteRepo } = makeUseCase();
    await useCase.execute(1, { ...DTO, dureeSecondes: 90 });
    expect(matchPenaliteRepo.create).toHaveBeenCalledWith(expect.objectContaining({ dureeSecondes: 90 }));
  });

  it('émet match-live (sans changement de score)', async () => {
    const { useCase, streamService } = makeUseCase();
    await useCase.execute(1, DTO);
    expect(streamService.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'match-live', numMatch: 1, score1: 1 }),
    );
  });

  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.TERMINE])('%s : autorisé', async (etat) => {
    const { useCase, matchPenaliteRepo } = makeUseCase(etat);
    await useCase.execute(1, DTO);
    expect(matchPenaliteRepo.create).toHaveBeenCalled();
  });

  it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE])('%s → 409', async (etat) => {
    const { useCase, matchPenaliteRepo } = makeUseCase(etat);
    await expect(useCase.execute(1, DTO)).rejects.toThrow(ConflictException);
    expect(matchPenaliteRepo.create).not.toHaveBeenCalled();
  });

  it('sans MatchLive → 404', async () => {
    const { useCase } = makeUseCase(null);
    await expect(useCase.execute(1, DTO)).rejects.toThrow(NotFoundException);
  });

  it('contrôle bloquant → 422, rien n’est créé', async () => {
    const controle = makeControleService({
      verifierPenalite: jest
        .fn()
        .mockRejectedValue(new UnprocessableEntityException({ code: 'DUREE_PENALITE_INVALIDE' })),
    });
    const { useCase, matchPenaliteRepo, streamService } = makeUseCase(MatchLiveEtat.EN_PAUSE, controle);
    await expect(useCase.execute(1, { ...DTO, dureeSecondes: 45 })).rejects.toThrow(UnprocessableEntityException);
    expect(matchPenaliteRepo.create).not.toHaveBeenCalled();
    expect(streamService.emit).not.toHaveBeenCalled();
  });
});
