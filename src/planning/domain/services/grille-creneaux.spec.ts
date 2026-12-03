import {
  analyserGrille,
  calculerGrille,
  GrilleInvalideError,
  LIMITES_GRILLE,
  ParametresGrille,
  verifierParametresGrille,
} from './grille-creneaux';

/** Instants UTC fixes : le calcul n'additionne que des minutes (G3). */
const a = (hhmm: string) => new Date(`2027-05-14T${hhmm}:00.000Z`);
const hh = (d: Date) => d.toISOString().slice(11, 16);

describe('calculerGrille (G1)', () => {
  it('critère 1 : repas J1, 11:20, 12 créneaux, 3 tables, décalage 5, 40 min', () => {
    const grille = calculerGrille({
      plages: [{ debut: a('11:20'), nbCreneaux: 12 }],
      capacite: 3,
      decalageMin: 5,
      dureeMin: 40,
    });
    expect(grille.map((c) => hh(c.debut))).toEqual([
      '11:20',
      '11:25',
      '11:30',
      '12:00',
      '12:05',
      '12:10',
      '12:40',
      '12:45',
      '12:50',
      '13:20',
      '13:25',
      '13:30',
    ]);
    expect(grille.map((c) => [c.groupe, c.place])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 0],
      [2, 1],
      [2, 2],
      [3, 0],
      [3, 1],
      [3, 2],
    ]);
    expect(hh(grille[11].fin)).toBe('14:10');
    expect(grille.map((c) => c.index)).toEqual([...Array(12).keys()]);
  });

  it('critère 2 : challenge J1, 2 à partir de 9:30 puis 10 à partir de 14:30, 1 place, 40 min', () => {
    const grille = calculerGrille({
      plages: [
        { debut: a('09:30'), nbCreneaux: 2 },
        { debut: a('14:30'), nbCreneaux: 10 },
      ],
      capacite: 1,
      decalageMin: 0,
      dureeMin: 40,
    });
    expect(grille.map((c) => hh(c.debut))).toEqual([
      '09:30',
      '10:10',
      '14:30',
      '15:10',
      '15:50',
      '16:30',
      '17:10',
      '17:50',
      '18:30',
      '19:10',
      '19:50',
      '20:30',
    ]);
    expect(grille.map((c) => c.plage)).toEqual([
      0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
    ]);
    // Chaque plage repart de son propre début : groupe remis à 0.
    expect(grille[2]).toMatchObject({
      index: 2,
      plage: 1,
      groupe: 0,
      place: 0,
    });
  });

  it('groupe incomplet en fin de plage (13 créneaux, 3 places)', () => {
    const grille = calculerGrille({
      plages: [{ debut: a('11:20'), nbCreneaux: 13 }],
      capacite: 3,
      decalageMin: 5,
      dureeMin: 40,
    });
    expect(grille[12]).toMatchObject({ groupe: 4, place: 0 });
    expect(hh(grille[12].debut)).toBe('14:00');
  });

  it('décalage 0 : les places d’un groupe partent ensemble', () => {
    const grille = calculerGrille({
      plages: [{ debut: a('12:00'), nbCreneaux: 4 }],
      capacite: 2,
      decalageMin: 0,
      dureeMin: 30,
    });
    expect(grille.map((c) => hh(c.debut))).toEqual([
      '12:00',
      '12:00',
      '12:30',
      '12:30',
    ]);
  });
});

describe('verifierParametresGrille (G4)', () => {
  const ok: ParametresGrille = {
    plages: [{ debut: a('11:20'), nbCreneaux: 12 }],
    capacite: 3,
    decalageMin: 5,
    dureeMin: 40,
  };

  it('accepte des paramètres valides et les bornes', () => {
    expect(() => verifierParametresGrille(ok)).not.toThrow();
    expect(() =>
      verifierParametresGrille({
        plages: [{ debut: a('08:00'), nbCreneaux: LIMITES_GRILLE.creneauxMax }],
        capacite: LIMITES_GRILLE.capaciteMax,
        decalageMin: LIMITES_GRILLE.decalageMax,
        dureeMin: LIMITES_GRILLE.dureeMax,
      }),
    ).not.toThrow();
  });

  it.each<[string, Partial<ParametresGrille>, string]>([
    ['aucune plage', { plages: [] }, 'entre 1 et 10 plages'],
    [
      'trop de plages',
      {
        plages: Array.from({ length: 11 }, () => ({
          debut: a('09:00'),
          nbCreneaux: 1,
        })),
      },
      'entre 1 et 10 plages',
    ],
    [
      'date invalide',
      { plages: [{ debut: new Date('x'), nbCreneaux: 1 }] },
      'heure de début invalide',
    ],
    [
      'plage vide',
      { plages: [{ debut: a('09:00'), nbCreneaux: 0 }] },
      'nombre de créneaux',
    ],
    [
      'nombre non entier',
      { plages: [{ debut: a('09:00'), nbCreneaux: 1.5 }] },
      'nombre de créneaux',
    ],
    [
      'total > 200',
      {
        plages: [
          { debut: a('09:00'), nbCreneaux: 150 },
          { debut: a('14:00'), nbCreneaux: 51 },
        ],
      },
      'Au plus 200 créneaux',
    ],
    ['capacité 0', { capacite: 0 }, 'places en parallèle'],
    ['capacité 21', { capacite: 21 }, 'places en parallèle'],
    ['durée 0', { dureeMin: 0 }, 'durée'],
    ['durée 601', { dureeMin: 601 }, 'durée'],
    ['décalage négatif', { decalageMin: -1 }, 'décalage'],
    ['décalage 121', { decalageMin: 121 }, 'décalage'],
  ])('refuse : %s', (_l, modif, message) => {
    expect(() => verifierParametresGrille({ ...ok, ...modif })).toThrow(
      GrilleInvalideError,
    );
    expect(() => verifierParametresGrille({ ...ok, ...modif })).toThrow(
      message,
    );
  });

  it('calculerGrille vérifie avant de calculer', () => {
    expect(() => calculerGrille({ ...ok, capacite: 0 })).toThrow(
      GrilleInvalideError,
    );
  });
});

describe('analyserGrille (G5)', () => {
  const grille = calculerGrille({
    plages: [{ debut: a('11:20'), nbCreneaux: 6 }],
    capacite: 3,
    decalageMin: 5,
    dureeMin: 40,
  });
  const journee = { debut: a('09:00'), fin: a('12:30') };

  it('hors journée : fin après la fin du jour, ou début avant son début', () => {
    const r = analyserGrille(grille, { journee, existants: [] });
    // Groupe 2 : 12:00–12:40, 12:05–12:45, 12:10–12:50 → finissent après 12:30.
    expect(r.creneaux.map((c) => c.horsJournee)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
    ]);
    expect(r.nbHorsJournee).toBe(3);
    const tot = analyserGrille(grille, {
      journee: { debut: a('11:25'), fin: a('23:00') },
      existants: [],
    });
    expect(tot.creneaux[0].horsJournee).toBe(true);
    expect(tot.nbHorsJournee).toBe(1);
  });

  it('bornes exactes : fin = fin du jour, début = début du jour → dans la journée', () => {
    const r = analyserGrille(grille, {
      journee: { debut: a('11:20'), fin: a('12:50') },
      existants: [],
    });
    expect(r.nbHorsJournee).toBe(0);
  });

  it('chevauchements sur [début, fin[ : contact exact non compté', () => {
    const r = analyserGrille(grille, {
      journee: { debut: a('08:00'), fin: a('22:00') },
      existants: [
        { id: 41, debut: a('11:00'), fin: a('11:20') }, // touche le premier, ne chevauche pas
        { id: 42, debut: a('11:50'), fin: a('12:02') }, // chevauche 11:20, 11:25, 11:30 et 12:00
        { id: 43, debut: a('13:00'), fin: a('13:40') }, // après tout
      ],
    });
    expect(r.creneaux.map((c) => c.chevauche)).toEqual([
      [42],
      [42],
      [42],
      [42],
      [],
      [],
    ]);
    expect(r.nbChevauchements).toBe(4);
  });

  it('grille vide : totaux nuls', () => {
    expect(analyserGrille([], { journee, existants: [] })).toEqual({
      creneaux: [],
      nbHorsJournee: 0,
      nbChevauchements: 0,
    });
  });
});
