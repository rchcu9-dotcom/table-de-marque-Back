import { GetAgendaGlaceUseCase } from './get-agenda-glace.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { makeMatchLive, makeMatchLiveRepo } from './__fixtures__/match-live.fixtures';
import { ligneMatch, ligneSurfacage } from './__fixtures__/agenda-glace.fixtures';

describe('GetAgendaGlaceUseCase', () => {
  it("fusionne l'agenda TA_MATCHS et tous les états live", async () => {
    const agendaRepo = {
      findLignes: jest
        .fn()
        .mockResolvedValue([
          ligneMatch(30, '10:35'),
          ligneSurfacage(1029, '09:48'),
          ligneMatch(29, '10:08'),
        ]),
    };
    const liveRepo = makeMatchLiveRepo({
      findAll: jest
        .fn()
        .mockResolvedValue([makeMatchLive({ numMatch: 29, etat: MatchLiveEtat.EN_COURS })]),
    });
    const useCase = new GetAgendaGlaceUseCase(agendaRepo as any, liveRepo as any);

    const agenda = await useCase.execute();

    expect(agendaRepo.findLignes).toHaveBeenCalledTimes(1);
    expect(liveRepo.findAll).toHaveBeenCalledTimes(1);
    expect(liveRepo.findByNumMatch).not.toHaveBeenCalled();
    expect(agenda.map((i) => (i.type === 'match' ? `${i.numMatch}:${i.etat}` : 'surfacage'))).toEqual([
      'surfacage',
      '29:EN_COURS',
      '30:PLANIFIE',
    ]);
  });

  it('agenda vide : tableau vide', async () => {
    const useCase = new GetAgendaGlaceUseCase(
      { findLignes: jest.fn().mockResolvedValue([]) } as any,
      makeMatchLiveRepo() as any,
    );

    await expect(useCase.execute()).resolves.toEqual([]);
  });
});
