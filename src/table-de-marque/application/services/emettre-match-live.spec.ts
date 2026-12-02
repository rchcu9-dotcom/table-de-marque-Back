import { emettreMatchLive } from './emettre-match-live';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { MatchLive } from '../../domain/entities/match-live.entity';

describe('emettreMatchLive', () => {
  it('diffuse l’état live complet (chrono, scores) en match-live', () => {
    const stream = { emit: jest.fn() };
    const maj = new Date('2027-05-22T08:10:00.000Z');
    emettreMatchLive(
      stream as any,
      new MatchLive(29, MatchLiveEtat.EN_PAUSE, 300, false, maj, 2, 1, maj, maj),
    );
    expect(stream.emit).toHaveBeenCalledWith({
      type: 'match-live',
      numMatch: 29,
      etat: 'EN_PAUSE',
      tempsEcouleSecondes: 300,
      chronoEnCours: false,
      chronoDerniereMajAt: '2027-05-22T08:10:00.000Z',
      score1: 2,
      score2: 1,
      timestamp: expect.any(Number),
    });
  });

  it('chronoDerniereMajAt null conservé', () => {
    const stream = { emit: jest.fn() };
    const d = new Date();
    emettreMatchLive(stream as any, new MatchLive(1, MatchLiveEtat.TERMINE, 0, false, null, 0, 0, d, d));
    expect(stream.emit.mock.calls[0][0].chronoDerniereMajAt).toBeNull();
  });
});
