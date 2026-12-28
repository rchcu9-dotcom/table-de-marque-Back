import { passageTerminable } from './passage-equipe';

describe('passageTerminable', () => {
  it('gardiens complets ou absents → terminable', () => {
    expect(
      passageTerminable({
        gardiens: [{ statut: 'COMPLET' }, { statut: 'ABSENT' }],
      }),
    ).toBe(true);
  });

  it('un gardien à 1 atelier sur 2 → non terminable', () => {
    expect(
      passageTerminable({
        gardiens: [{ statut: 'COMPLET' }, { statut: 'UN_SUR_DEUX' }],
      }),
    ).toBe(false);
  });

  it('règle des joueurs de champ (feature 1) combinée', () => {
    expect(
      passageTerminable({
        gardiens: [{ statut: 'COMPLET' }],
        joueursChampPasses: false,
      }),
    ).toBe(false);
    expect(
      passageTerminable({
        gardiens: [{ statut: 'COMPLET' }],
        joueursChampPasses: true,
      }),
    ).toBe(true);
  });
});
