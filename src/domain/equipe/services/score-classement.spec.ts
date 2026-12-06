import { scoreRetenuPourClassement } from './score-classement';

describe('scoreRetenuPourClassement', () => {
  const termine = { termine: true, score1: 3, score2: 1 };
  const enCours = { termine: false, score1: null, score2: null };

  it('ligne match_live VALIDE : score du cache live', () => {
    expect(
      scoreRetenuPourClassement(termine, { etat: 'VALIDE', score1Cache: 4, score2Cache: 2 }),
    ).toEqual({ scoreA: 4, scoreB: 2 });
  });

  it.each(['EN_COURS', 'TERMINE', 'ROUVERT', ''])(
    'ligne match_live %p (non validée) : rien, même si TA_MATCHS est terminé',
    (etat) => {
      expect(
        scoreRetenuPourClassement(termine, { etat, score1Cache: 4, score2Cache: 2 }),
      ).toBeNull();
    },
  );

  it('sans ligne live : TA_MATCHS terminé fait foi', () => {
    expect(scoreRetenuPourClassement(termine, null)).toEqual({ scoreA: 3, scoreB: 1 });
  });

  it('sans ligne live : score null d\'un match terminé compté 0', () => {
    expect(
      scoreRetenuPourClassement({ termine: true, score1: null, score2: 2 }, null),
    ).toEqual({ scoreA: 0, scoreB: 2 });
  });

  it('sans ligne live et match non terminé : rien', () => {
    expect(scoreRetenuPourClassement(enCours, null)).toBeNull();
  });
});
