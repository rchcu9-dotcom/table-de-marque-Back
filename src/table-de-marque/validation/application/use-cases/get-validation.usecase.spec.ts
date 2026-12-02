import { NotFoundException } from '@nestjs/common';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { GetValidationUseCase } from './get-validation.usecase';

// Spec tdm-validation-resultat-et-impact, track A4.7 : GET :n/validation.

const T = new Date();
const live = (etat: MatchLiveEtat, s1: number, s2: number) =>
  new MatchLive(41, etat, 0, false, null, s1, s2, T, T, etat === MatchLiveEtat.VALIDE ? { initiales: 'JD', valideAt: T, vainqueurTabEquipeId: 7 } : null);

function make(l: MatchLive | null, aElimination = true) {
  const deps = {
    matchLiveRepo: { findByNumMatch: jest.fn().mockResolvedValue(l) },
    matchWriter: { trouverEquipesMatch: jest.fn().mockResolvedValue({ equipeId1: 1, equipeId2: 7, equipe1Nom: 'Rennes', equipe2Nom: 'Angers' }) },
    reglesService: { getRegles: jest.fn().mockResolvedValue({ numMatch: 41 }) },
    controleJournal: { controlerJournal: jest.fn().mockResolvedValue([{ code: 'X', message: 'm', cible: { type: 'but', id: 1 } }]) },
    dependances: { estAElimination: jest.fn().mockResolvedValue(aElimination) },
    transaction: { audit: jest.fn().mockResolvedValue([{ action: 'VALIDER' }]) },
  };
  const usecase = new GetValidationUseCase(
    deps.matchLiveRepo as any, deps.matchWriter as any, deps.reglesService as any,
    deps.controleJournal as any, deps.dependances as any, deps.transaction as any,
  );
  return { usecase, ...deps };
}

describe('GetValidationUseCase', () => {
  it('404 sans match_live', async () => {
    await expect(make(null).usecase.execute(41)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('TERMINE à égalité, à élimination : tabRequis, blocages calculés, équipes et audit', async () => {
    const { usecase, controleJournal } = make(live(MatchLiveEtat.TERMINE, 2, 2));

    const r = await usecase.execute(41);

    expect(controleJournal.controlerJournal).toHaveBeenCalledWith(41, { numMatch: 41 });
    expect(r).toEqual({
      numMatch: 41,
      etat: 'TERMINE',
      validation: null,
      aElimination: true,
      tabRequis: true,
      equipes: { equipeId1: 1, equipeId2: 7, equipe1Nom: 'Rennes', equipe2Nom: 'Angers' },
      blocages: [expect.objectContaining({ code: 'X' })],
      audit: [{ action: 'VALIDER' }],
    });
  });

  it('score non nul ou match sans élimination : tabRequis faux', async () => {
    expect((await make(live(MatchLiveEtat.TERMINE, 3, 2)).usecase.execute(41)).tabRequis).toBe(false);
    expect((await make(live(MatchLiveEtat.TERMINE, 2, 2), false).usecase.execute(41)).tabRequis).toBe(false);
  });

  it('VALIDE : validation exposée, journal non contrôlé', async () => {
    const { usecase, controleJournal, reglesService } = make(live(MatchLiveEtat.VALIDE, 2, 2));

    const r = await usecase.execute(41);

    expect(r.validation).toEqual({ initiales: 'JD', valideAt: T, vainqueurTabEquipeId: 7 });
    expect(r.blocages).toEqual([]);
    expect(controleJournal.controlerJournal).not.toHaveBeenCalled();
    expect(reglesService.getRegles).not.toHaveBeenCalled();
  });
});
