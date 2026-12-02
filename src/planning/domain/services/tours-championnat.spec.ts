/**
 * Tours de championnat (spec planning-phase-sur-plusieurs-jours, P1 et P2) :
 * méthode du cercle, conforme aux tours de l'agenda 2027.
 */
import * as fs from 'fs';
import * as path from 'path';
import { nombreTours, Paire, toursCercle } from './tours-championnat';

const CSV = path.resolve(
  __dirname,
  '../../../../../data/exports/agenda-sportif-2027.csv',
);
const lignesCsv = fs
  .readFileSync(CSV, 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(';'));

const POULE_A = [
  'Meudon',
  'Champigny',
  'Les Volants',
  'Rennes',
  'Tours',
  'Caen',
];
const POULE_B = [
  'Neuilly',
  'Dammarie',
  'La Roche',
  'Brest',
  'Le Mans',
  'Meyrin',
];

/** Rencontres de la poule dans l'ordre du CSV, découpées en tours de 3 (6 équipes). */
function toursDuCsv(poule: 'Poule A' | 'Poule B'): string[][] {
  const rencontres = lignesCsv
    .filter((c) => c[5] === 'Brassage' && c[6] === poule)
    .map((c) => `${c[7]}-${c[8]}`);
  const tours: string[][] = [];
  for (let i = 0; i < rencontres.length; i += 3)
    tours.push(rencontres.slice(i, i + 3));
  return tours;
}

const enChaines = (tours: Paire[][]) =>
  tours.map((t) => t.map((p) => `${p.refA}-${p.refB}`));

describe('nombreTours (P2)', () => {
  it.each([
    [0, 0],
    [1, 0],
    [2, 1],
    [3, 3],
    [4, 3],
    [5, 5],
    [6, 5],
    [7, 7],
    [8, 7],
  ])('%i équipes → %i tours', (n, attendu) => {
    expect(nombreTours(n)).toBe(attendu);
  });
});

describe('toursCercle (P1)', () => {
  it('6 équipes : 5 tours de 3 rencontres, chaque équipe joue une fois par tour, 15 rencontres distinctes', () => {
    const tours = toursCercle(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(tours).toHaveLength(5);
    const toutes = new Set<string>();
    for (const tour of tours) {
      expect(tour).toHaveLength(3);
      const equipes = tour.flatMap((p) => [p.refA, p.refB]);
      expect(new Set(equipes).size).toBe(6);
      for (const p of tour) toutes.add([p.refA, p.refB].sort().join('-'));
    }
    expect(toutes.size).toBe(15);
  });

  it('variante canonique : première équipe fixe, a[i] contre a[n−1−i], rotation des autres vers la droite', () => {
    expect(enChaines(toursCercle(['a', 'b', 'c', 'd']))).toEqual([
      ['a-d', 'b-c'],
      ['a-c', 'd-b'],
      ['a-b', 'c-d'],
    ]);
  });

  it.each([
    ['Poule A', POULE_A],
    ['Poule B', POULE_B],
  ] as const)(
    '%s : mêmes tours que agenda-sportif-2027.csv, orientation comprise',
    (poule, equipes) => {
      const obtenus = enChaines(toursCercle([...equipes]));
      const attendus = toursDuCsv(poule);
      expect(attendus).toHaveLength(5);
      // L'ordre à l'intérieur d'un tour relève de l'ordonnancement (J2 du CSV) ; l'orientation, non.
      expect(obtenus.map((t) => [...t].sort())).toEqual(
        attendus.map((t) => [...t].sort()),
      );
    },
  );

  it('les 4 tours du J1 du CSV sont, dans l’ordre, les tours 0 à 3 du cercle', () => {
    const tours = enChaines(toursCercle([...POULE_A]));
    expect(toursDuCsv('Poule A').slice(0, 4)).toEqual(tours.slice(0, 4));
  });

  it('effectif impair (5) : 5 tours, une équipe exempte par tour, 10 rencontres', () => {
    const refs = ['a', 'b', 'c', 'd', 'e'];
    const tours = toursCercle(refs);
    expect(tours).toHaveLength(5);
    const exemptes: string[] = [];
    const toutes = new Set<string>();
    for (const tour of tours) {
      expect(tour).toHaveLength(2);
      const equipes = tour.flatMap((p) => [p.refA, p.refB]);
      expect(new Set(equipes).size).toBe(4);
      exemptes.push(...refs.filter((r) => !equipes.includes(r)));
      for (const p of tour) toutes.add([p.refA, p.refB].sort().join('-'));
    }
    expect(toutes.size).toBe(10);
    // Chaque équipe est exempte exactement une fois.
    expect([...exemptes].sort()).toEqual(refs);
  });

  it('effectif 3 : 3 tours d’une rencontre', () => {
    const tours = toursCercle(['a', 'b', 'c']);
    expect(tours.map((t) => t.length)).toEqual([1, 1, 1]);
  });

  it('déterministe et sans effet de bord sur la liste reçue', () => {
    const refs = ['a', 'b', 'c', 'd', 'e', 'f'];
    const copie = [...refs];
    expect(toursCercle(refs)).toEqual(toursCercle(refs));
    expect(refs).toEqual(copie);
  });

  it('moins de 2 équipes : aucun tour ; 2 équipes : un tour', () => {
    expect(toursCercle([])).toEqual([]);
    expect(toursCercle(['a'])).toEqual([]);
    expect(enChaines(toursCercle(['a', 'b']))).toEqual([['a-b']]);
  });
});
