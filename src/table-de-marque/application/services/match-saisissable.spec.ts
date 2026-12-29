import { ConflictException, NotFoundException } from '@nestjs/common';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { assertEvenementDuMatch, chargerMatchSaisissable } from './match-saisissable';
import { makeMatchLive, makeMatchLiveRepo } from '../use-cases/__fixtures__/match-live.fixtures';

describe('chargerMatchSaisissable', () => {
  it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.EN_PAUSE])('%s : renvoie le match live', async (etat) => {
    const ml = makeMatchLive({ etat });
    const repo = makeMatchLiveRepo({ findByNumMatch: jest.fn().mockResolvedValue(ml) });
    await expect(chargerMatchSaisissable(repo as any, 1)).resolves.toBe(ml);
  });

  it('404 sans ligne match_live, avant le contrôle d’état', async () => {
    const repo = makeMatchLiveRepo();
    await expect(chargerMatchSaisissable(repo as any, 4)).rejects.toThrow(NotFoundException);
  });

  it('409 si l’état ne permet pas la saisie', async () => {
    const repo = makeMatchLiveRepo({
      findByNumMatch: jest.fn().mockResolvedValue(makeMatchLive({ etat: MatchLiveEtat.VALIDE })),
    });
    await expect(chargerMatchSaisissable(repo as any, 1)).rejects.toThrow(ConflictException);
  });
});

describe('assertEvenementDuMatch', () => {
  it('accepte un événement du match', () => {
    expect(() => assertEvenementDuMatch({ numMatch: 3 }, 3, 'But', 1)).not.toThrow();
  });

  it.each([null, { numMatch: 4 }])('404 pour %p', (evt) => {
    expect(() => assertEvenementDuMatch(evt, 3, 'But', 12)).toThrow(
      new NotFoundException('But 12 introuvable pour le match 3'),
    );
  });
});
