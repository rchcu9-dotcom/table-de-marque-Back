import { joueur } from '../application/__fixtures__/challenge-saisie.fixtures';
import { construireFicheJoueur, type FicheJoueur } from './fiche-joueur';
import {
  atelierCourantSuggere,
  fileAtelier,
  filesAteliers,
  trierJoueurs,
} from './file-passage';
import {
  cleSaisie,
  type DernieresSaisies,
} from './repositories/challenge-saisie.repository';

function fiches(
  defs: {
    id: number;
    numero: number;
    nom?: string;
    vitesse?: number;
    absentVitesse?: boolean;
  }[],
): FicheJoueur[] {
  const d: DernieresSaisies = new Map();
  defs.forEach((x, i) => {
    if (x.absentVitesse)
      d.set(cleSaisie(x.id, 'vitesse'), {
        nature: 'ABSENT',
        saisieId: 100 + i,
      });
  });
  return defs.map((x) =>
    construireFicheJoueur(
      joueur({
        id: x.id,
        numero: x.numero,
        nom: x.nom ?? `N${x.id}`,
        position: 'ATT',
        timeVitesse: x.vitesse ?? 0,
      }),
      d,
      5,
    ),
  );
}

describe('Ordre de passage par numéro (critère 1)', () => {
  it('trierJoueurs : numéro croissant, puis nom', () => {
    const t = trierJoueurs([
      { numero: 12, nom: 'B' },
      { numero: 3, nom: 'Z' },
      { numero: 12, nom: 'A' },
    ]);
    expect(t.map((x) => `${x.numero}${x.nom}`)).toEqual(['3Z', '12A', '12B']);
  });

  it('le joueur en piste est le premier à passer ; le suivant ensuite', () => {
    const f = fiches([
      { id: 1, numero: 12 },
      { id: 2, numero: 4 },
      { id: 3, numero: 7 },
    ]);
    expect(fileAtelier(f, 'vitesse')).toEqual({
      ordre: [2, 3, 1],
      enPiste: 2,
      suivant: 3,
      restants: 3,
      absents: [],
    });
  });

  it('avancement automatique : un joueur saisi sort de la file', () => {
    const f = fiches([
      { id: 2, numero: 4, vitesse: 14_000 },
      { id: 3, numero: 7 },
      { id: 1, numero: 12 },
    ]);
    expect(fileAtelier(f, 'vitesse')).toMatchObject({
      enPiste: 3,
      suivant: 1,
      restants: 2,
    });
  });

  it('un absent est sauté, listé dans absents', () => {
    const f = fiches([
      { id: 2, numero: 4, absentVitesse: true },
      { id: 3, numero: 7 },
    ]);
    expect(fileAtelier(f, 'vitesse')).toMatchObject({
      enPiste: 3,
      suivant: null,
      restants: 1,
      absents: [2],
    });
  });

  it('tous passés : personne en piste', () => {
    const f = fiches([{ id: 2, numero: 4, vitesse: 9_000 }]);
    expect(fileAtelier(f, 'vitesse')).toMatchObject({
      enPiste: null,
      suivant: null,
      restants: 0,
    });
  });

  it('filesAteliers + atelierCourantSuggere suivent l’ordre imposé Vitesse → Tir → Glisse', () => {
    const f = fiches([
      { id: 1, numero: 1, vitesse: 9_000 },
      { id: 2, numero: 2, vitesse: 9_500 },
    ]);
    const files = filesAteliers(f);
    expect(Object.keys(files)).toEqual(['vitesse', 'tir', 'glisse']);
    expect(atelierCourantSuggere(files)).toBe('tir');
    expect(atelierCourantSuggere(filesAteliers([]))).toBeNull();
    expect(
      atelierCourantSuggere(filesAteliers(fiches([{ id: 1, numero: 1 }]))),
    ).toBe('vitesse');
  });
});
