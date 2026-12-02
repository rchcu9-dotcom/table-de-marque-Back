import { MatchPreparation } from './match-preparation.entity';

const T = new Date('2026-11-21T09:30:00.000Z');

describe('MatchPreparation', () => {
  it('vide() : rien de fait, aucune trace de mise à jour', () => {
    const prep = MatchPreparation.vide(29);

    expect(prep).toMatchObject({
      numMatch: 29,
      equipe1AppeleeAt: null,
      equipe2AppeleeAt: null,
      feuillesVerifiees: false,
      arbitresPresents: false,
      updatedBy: null,
      updatedAt: null,
    });
    expect(prep.complete).toBe(false);
  });

  it('complete est vrai quand les 4 éléments sont faits', () => {
    expect(new MatchPreparation(1, T, T, true, true, 7, T).complete).toBe(true);
  });

  it.each([
    ['équipe 1 non appelée', new MatchPreparation(1, null, T, true, true, null, T)],
    ['équipe 2 non appelée', new MatchPreparation(1, T, null, true, true, null, T)],
    ['feuilles non vérifiées', new MatchPreparation(1, T, T, false, true, null, T)],
    ['arbitres absents', new MatchPreparation(1, T, T, true, false, null, T)],
  ])('complete est faux si %s', (_cas, prep) => {
    expect(prep.complete).toBe(false);
  });
});
