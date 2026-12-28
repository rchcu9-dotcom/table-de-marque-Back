import {
  FORMAT_VITESSE_JOUEURS,
  FinalesImpossiblesError,
  composerDemies,
  composerQuarts,
  construireTableau,
  controlerArrivees,
  coursesDependantes,
  dependantesValidees,
  estTourFinale,
  horairesPhases,
  ordreArrivee,
  phaseDuLibelle,
  qualifierJ1,
  trouverCourse,
  type Arrivee,
  type CandidatJ1,
  type ResultatCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — règles pures (critères 1 à 3).

const candidat = (p: Partial<CandidatJ1> & { taJoueurId: number }): CandidatJ1 => ({
  taEquipeId: 1,
  numero: p.taJoueurId,
  prenom: `P${p.taJoueurId}`,
  nom: `N${p.taJoueurId}`,
  tempsJ1Ms: 10_000 + p.taJoueurId,
  ...p,
});

/**
 * 12 équipes de 3 joueurs. L'id des 24 qualifiés est leur rang J1 : l'équipe e
 * aligne les rangs e et 25 − e, plus un 3e joueur (id 100 + e) moins rapide.
 */
function classement12Equipes(): CandidatJ1[] {
  return Array.from({ length: 12 }, (_, i) => i + 1).flatMap((e) => [
    candidat({ taJoueurId: 100 + e, taEquipeId: e, tempsJ1Ms: 30_000 + e }),
    candidat({ taJoueurId: 25 - e, taEquipeId: e }),
    candidat({ taJoueurId: e, taEquipeId: e }),
  ]);
}

const tirage24 = () => composerQuarts(qualifierJ1(classement12Equipes()));
const LE = new Date('2027-05-23T09:00:00.000Z');
/** Course validée : les coureurs dans l'ordre d'arrivée. */
const resultat = (tour: TourFinale, numero: number, ordre: number[]): ResultatCourse => ({
  tour,
  numero,
  arrivees: ordre.map((taJoueurId, i) => ({ taJoueurId, place: i + 1, abandon: false })),
  valideeLe: LE,
});
/** Les 8 quarts, gagnés par `vainqueurs[i]` (les autres dans l'ordre des couloirs). */
const quarts = (vainqueurs: number[]): ResultatCourse[] =>
  vainqueurs.map((v, i) => {
    const q = i + 1;
    return resultat('QF', q, [v, ...[q, 8 + q, 25 - q].filter((id) => id !== v)]);
  });

describe('qualifierJ1', () => {
  it('critère 1 : 12 équipes → 24 qualifiés, les 2 meilleurs de chaque équipe, rangs 1 à 24', () => {
    const q = qualifierJ1(classement12Equipes());
    expect(q.map((c) => c.taJoueurId)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(q.map((c) => c.rangJ1)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    for (let e = 1; e <= 12; e++) expect(q.filter((c) => c.taEquipeId === e)).toHaveLength(2);
  });

  it('le 3e d’une équipe n’est pas qualifié, même plus rapide que les autres équipes', () => {
    const q = qualifierJ1([
      candidat({ taJoueurId: 1, taEquipeId: 1, tempsJ1Ms: 9_000 }),
      candidat({ taJoueurId: 2, taEquipeId: 1, tempsJ1Ms: 9_100 }),
      candidat({ taJoueurId: 3, taEquipeId: 1, tempsJ1Ms: 9_200 }),
      candidat({ taJoueurId: 4, taEquipeId: 2, tempsJ1Ms: 15_000 }),
    ]);
    expect(q.map((c) => c.taJoueurId)).toEqual([1, 2, 4]);
  });

  it('temps non saisi (0) : jamais qualifié, l’équipe n’est pas repêchée', () => {
    const q = qualifierJ1([
      candidat({ taJoueurId: 1, tempsJ1Ms: 0 }),
      candidat({ taJoueurId: 2, tempsJ1Ms: 12_000 }),
    ]);
    expect(q.map((c) => c.taJoueurId)).toEqual([2]);
  });

  it('égalité : nom, prénom, puis id, quel que soit l’ordre d’entrée', () => {
    const t = 12_000;
    const c = [
      candidat({ taJoueurId: 9, taEquipeId: 1, nom: 'Émile', prenom: 'Zoé', tempsJ1Ms: t }),
      candidat({ taJoueurId: 8, taEquipeId: 2, nom: 'Émile', prenom: 'Ana', tempsJ1Ms: t }),
      candidat({ taJoueurId: 7, taEquipeId: 3, nom: 'Dupont', prenom: 'Max', tempsJ1Ms: t }),
      candidat({ taJoueurId: 6, taEquipeId: 4, nom: 'Dupont', prenom: 'Max', tempsJ1Ms: t }),
    ];
    expect(qualifierJ1(c).map((x) => x.taJoueurId)).toEqual([6, 7, 8, 9]);
    expect(qualifierJ1([...c].reverse()).map((x) => x.taJoueurId)).toEqual([6, 7, 8, 9]);
  });
});

describe('composerQuarts', () => {
  const parQuart = (tirage: ReturnType<typeof composerQuarts>) =>
    Array.from({ length: 8 }, (_, i) => tirage.filter((q) => q.quart === i + 1).map((q) => q.rangJ1));

  it('critère 1 : quart k = rangs k, 8 + k et 25 − k', () => {
    expect(parQuart(tirage24())).toEqual([
      [1, 9, 24],
      [2, 10, 23],
      [3, 11, 22],
      [4, 12, 21],
      [5, 13, 20],
      [6, 14, 19],
      [7, 15, 18],
      [8, 16, 17],
    ]);
  });

  it('moins de 24 qualifiés : les rangs absents laissent le couloir vide', () => {
    const vingt = qualifierJ1(classement12Equipes()).slice(0, 20);
    expect(parQuart(composerQuarts(vingt)).map((q) => q.length)).toEqual([2, 2, 2, 2, 3, 3, 3, 3]);
  });

  it('8 qualifiés : un partant par quart ; 7 : finales impossibles', () => {
    const tous = qualifierJ1(classement12Equipes());
    expect(parQuart(composerQuarts(tous.slice(0, 8)))).toEqual([[1], [2], [3], [4], [5], [6], [7], [8]]);
    expect(() => composerQuarts(tous.slice(0, 7))).toThrow(FinalesImpossiblesError);
  });
});

describe('composerDemies : serpentin selon le temps du J1', () => {
  const v = (rangs: number[]) => rangs.map((r) => ({ taJoueurId: r, rangJ1: r }));

  it('favoris tous vainqueurs : 1, 4, 5, 8 et 2, 3, 6, 7', () => {
    expect(composerDemies(v([1, 2, 3, 4, 5, 6, 7, 8]))).toEqual([[1, 4, 5, 8], [2, 3, 6, 7]]);
  });

  it('avec surprises : 1, 6, 8, 21 et 3, 5, 10, 15', () => {
    expect(composerDemies(v([1, 10, 3, 21, 5, 6, 15, 8]))).toEqual([[1, 6, 8, 21], [3, 5, 10, 15]]);
  });
});

describe('construireTableau', () => {
  const favoris = [1, 2, 3, 4, 5, 6, 7, 8];
  const demies = [resultat('DF', 1, [4, 1, 8, 5]), resultat('DF', 2, [2, 7, 3, 6])];

  it('au départ : 8 quarts à courir, demies et finale en attente, prochaine = QF1', () => {
    const t = construireTableau(tirage24(), []);
    expect(t.tours.QF.courses.map((c) => c.statut)).toEqual(Array(8).fill('A_COURIR'));
    expect(t.tours.QF.courses[0].partants).toEqual([1, 9, 24]);
    expect([...t.tours.DF.courses, ...t.tours.F.courses].map((c) => [c.statut, c.partants])).toEqual(
      Array(3).fill(['EN_ATTENTE', []]),
    );
    expect(t.prochaineCourse).toEqual({ tour: 'QF', numero: 1 });
    expect(t).toMatchObject({ vainqueur: null, classementFinal: null });
  });

  it('7 quarts sur 8 : compteur 7/8, les demies attendent toujours', () => {
    const t = construireTableau(tirage24(), quarts(favoris).filter((r) => r.numero !== 3));
    expect(t.tours.QF).toMatchObject({ validees: 7, total: 8 });
    expect(t.tours.DF.courses.map((c) => c.statut)).toEqual(['EN_ATTENTE', 'EN_ATTENTE']);
    expect(t.prochaineCourse).toEqual({ tour: 'QF', numero: 3 });
  });

  it('critère 2 : 8 quarts validés remplissent les 2 demies (couloirs par rang J1)', () => {
    const t = construireTableau(tirage24(), quarts([1, 10, 3, 21, 5, 6, 15, 8]));
    expect(t.tours.QF.courses.map((c) => c.qualifies)).toEqual([[1], [10], [3], [21], [5], [6], [15], [8]]);
    expect(t.tours.DF.courses.map((c) => c.partants)).toEqual([[1, 6, 8, 21], [3, 5, 10, 15]]);
    expect(t.prochaineCourse).toEqual({ tour: 'DF', numero: 1 });
    expect(t.tours.F.courses[0].statut).toBe('EN_ATTENTE');
  });

  it('critère 2 : une seule demie ne suffit pas, les 2 remplissent la finale', () => {
    expect(construireTableau(tirage24(), [...quarts(favoris), demies[0]]).tours.F.courses[0].statut).toBe('EN_ATTENTE');
    const t = construireTableau(tirage24(), [...quarts(favoris), ...demies]);
    expect(t.tours.DF.courses.map((c) => c.qualifies)).toEqual([[4, 1], [2, 7]]);
    expect(t.tours.F.courses[0]).toMatchObject({ statut: 'A_COURIR', partants: [1, 2, 4, 7] });
    expect(t.prochaineCourse).toEqual({ tour: 'F', numero: 1 });
  });

  it('finale : classement 1 à 4, abandon en dernier et sans place, vainqueur', () => {
    const finale: ResultatCourse = {
      tour: 'F',
      numero: 1,
      valideeLe: LE,
      arrivees: [
        { taJoueurId: 1, place: null, abandon: true },
        { taJoueurId: 2, place: 3, abandon: false },
        { taJoueurId: 4, place: 2, abandon: false },
        { taJoueurId: 7, place: 1, abandon: false },
      ],
    };
    const t = construireTableau(tirage24(), [...quarts(favoris), ...demies, finale]);
    expect(t.vainqueur).toBe(7);
    expect(t.classementFinal?.map((a) => [a.taJoueurId, a.place])).toEqual([[7, 1], [4, 2], [2, 3], [1, null]]);
    expect(t.prochaineCourse).toBeNull();
  });

  it('critère 3 : sans le quart rouvert, les demies et la finale enregistrées ne comptent plus', () => {
    const finale = resultat('F', 1, [1, 2, 4, 7]);
    const t = construireTableau(tirage24(), [...quarts(favoris).slice(1), ...demies, finale]);
    expect(t.tours.DF).toMatchObject({ validees: 0 });
    expect(t.tours.F.courses[0]).toMatchObject({ statut: 'EN_ATTENTE', partants: [] });
    expect(t.vainqueur).toBeNull();
  });

  it('résultat dont les coureurs ne sont plus les partants : ignoré, course à courir', () => {
    const t = construireTableau(tirage24(), [resultat('QF', 1, [1, 9, 23]), resultat('QF', 2, [2, 10])]);
    expect(t.tours.QF.courses.slice(0, 2).map((c) => c.statut)).toEqual(['A_COURIR', 'A_COURIR']);
  });

  it('tirage vide : tout est en attente', () => {
    const t = construireTableau([], []);
    expect(t.prochaineCourse).toBeNull();
    expect(t.tours.QF.courses.every((c) => c.statut === 'EN_ATTENTE')).toBe(true);
  });

  it('dependantesValidees : seulement les courses déjà validées ; trouverCourse', () => {
    const t = construireTableau(tirage24(), [...quarts(favoris), demies[1]]);
    expect(dependantesValidees(t, 'QF', 5)).toEqual([{ tour: 'DF', numero: 2 }]);
    expect(dependantesValidees(t, 'DF', 2)).toEqual([]);
    expect(trouverCourse(t, 'DF', 2)?.statut).toBe('VALIDEE');
    expect(trouverCourse(t, 'QF', 9)).toBeNull();
  });
});

it('coursesDependantes : un quart nourrit les 2 demies et la finale, une demie la finale', () => {
  expect(coursesDependantes('QF', 6)).toEqual([
    { tour: 'DF', numero: 1 },
    { tour: 'DF', numero: 2 },
    { tour: 'F', numero: 1 },
  ]);
  expect(coursesDependantes('DF', 1)).toEqual([{ tour: 'F', numero: 1 }]);
  expect(coursesDependantes('F', 1)).toEqual([]);
});

describe('controlerArrivees', () => {
  /** place, 'AB' ou null par coureur ; mêmes cas que front controlesCourse.test.ts. */
  const arr = (...choix: (number | 'AB' | null)[]): Arrivee[] =>
    choix.map((c, i) => ({ taJoueurId: i + 1, place: c === 'AB' ? null : c, abandon: c === 'AB' }));
  const { QF, DF, F } = FORMAT_VITESSE_JOUEURS;

  it.each([
    ['quart complet', arr(2, 1, 3), QF.qualifies],
    ['quart avec 2 abandons', arr('AB', 1, 'AB'), QF.qualifies],
    ['demie avec 2 abandons', arr(2, 'AB', 1, 'AB'), DF.qualifies],
    ['finale avec 1 arrivant', arr('AB', 'AB', 1, 'AB'), F.qualifies],
  ])('accepte : %s', (_nom, arrivees, qualifies) => {
    expect(controlerArrivees(arrivees.map((a) => a.taJoueurId), arrivees, qualifies)).toEqual({ ok: true });
  });

  it.each([
    ['couloir vide', arr(1, null, 2), 1, 'PLACE_MANQUANTE', 'Chaque couloir doit avoir une place ou « Ab. ».'],
    ['place en double', arr(1, 2, 2), 1, 'PLACE_EN_DOUBLE', 'La place 2 est donnée deux fois.'],
    ['places qui ne se suivent pas', arr(1, 3, 'AB'), 1, 'PLACES_NON_CONSECUTIVES', 'Les places doivent se suivre à partir de 1.'],
    ['places sans 1er', arr(2, 3, 4, 'AB'), 2, 'PLACES_NON_CONSECUTIVES', 'Les places doivent se suivre à partir de 1.'],
    ['quart sans arrivant', arr('AB', 'AB', 'AB'), 1, 'ARRIVANTS_INSUFFISANTS', 'Il faut au moins 1 arrivant pour désigner les qualifiés.'],
    ['demie à 1 arrivant', arr(1, 'AB', 'AB', 'AB'), 2, 'ARRIVANTS_INSUFFISANTS', 'Il faut au moins 2 arrivants pour désigner les qualifiés.'],
    ['finale sans arrivant', arr('AB', 'AB', 'AB', 'AB'), 0, 'ARRIVANTS_INSUFFISANTS', 'Il faut au moins 1 arrivant pour désigner les qualifiés.'],
  ])('refuse : %s', (_nom, arrivees, qualifies, code, message) => {
    expect(controlerArrivees(arrivees.map((a) => a.taJoueurId), arrivees, qualifies)).toEqual({ ok: false, code, message });
  });

  it('refuse un coureur étranger, en double ou manquant, et une place avec abandon', () => {
    for (const [partants, arrivees] of [
      [[1, 2], arr(1, 2, 3)],
      [[1, 2, 9], arr(1, 2, 3)],
      [[1, 2, 3, 4], arr(1, 2, 3)],
      [[1, 2], [...arr(1), ...arr(2)]],
    ] as [number[], Arrivee[]][]) {
      expect(controlerArrivees(partants, arrivees, 1)).toMatchObject({ code: 'COUREUR_INCONNU' });
    }
    expect(controlerArrivees([1], [{ taJoueurId: 1, place: 1, abandon: true }], 1)).toMatchObject({ code: 'PLACE_MANQUANTE' });
  });

  it('ordreArrivee : places croissantes puis abandons, sans modifier l’entrée', () => {
    const entree = arr('AB', 2, 1);
    expect(ordreArrivee(entree).map((a) => a.taJoueurId)).toEqual([3, 2, 1]);
    expect(entree[0].abandon).toBe(true);
  });
});

describe('horairesPhases', () => {
  it.each([
    ['Challenge – quarts vitesse', 'QF'],
    ['CHALLENGE demi-finales', 'DF'],
    ['Challenge – Finale vitesse', 'F'],
    ['Challenge quarts de finale', 'QF'],
    ['Challenge', null],
    ['Challenge – finale gardiens', null],
    ['Challenge mitraillette finale', null],
    ['Repas finale', null],
  ])('%s → %s', (label, phase) => {
    expect(phaseDuLibelle(label)).toBe(phase);
  });

  it('retient le début le plus tôt, null sans créneau', () => {
    const d = (h: string) => new Date(`2027-05-23T${h}:00.000Z`);
    expect(
      horairesPhases([
        { debut: d('09:00'), activiteLabel: 'Challenge quarts' },
        { debut: d('08:00'), activiteLabel: 'Challenge quarts' },
        { debut: d('10:00'), activiteLabel: 'Challenge quarts' },
        { debut: d('07:00'), activiteLabel: 'Repas' },
      ]),
    ).toEqual({ QF: d('08:00'), DF: null, F: null });
  });
});

it('estTourFinale', () => {
  expect(['QF', 'DF', 'F', 'qf', null].map(estTourFinale)).toEqual([true, true, true, false, false]);
});
