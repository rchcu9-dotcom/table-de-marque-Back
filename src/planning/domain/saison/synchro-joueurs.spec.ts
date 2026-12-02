import {
  JoueurDossierSource,
  LigneTaJoueur,
  PerformancesTaJoueur,
  TA_JOUEUR_PERFS_VIDES,
  aPerformances,
  planVide,
  planifierSynchroJoueurs,
  posteTaDepuisDossier,
} from './synchro-joueurs';

const j = (
  cleEquipe: string,
  dossierJoueurId: number,
  nom: string,
  prenom: string,
  numero: number,
  poste = 'ATT',
): JoueurDossierSource => ({ cleEquipe, dossierJoueurId, nom, prenom, numero, poste });

const l = (
  id: number,
  equipeId: number,
  nom: string,
  prenom: string,
  extra: Partial<LigneTaJoueur> = {},
): LigneTaJoueur => ({
  id,
  equipeId,
  numero: 0,
  position: 'A',
  nom,
  prenom,
  aPerformances: false,
  ...extra,
});

const TA = new Map([
  ['ref:100', 1],
  ['ref:101', 2],
]);

function planifier(
  joueurs: JoueurDossierSource[],
  existantes: LigneTaJoueur[] = [],
  opts: { cles?: string[]; supprimees?: number[]; ta?: Map<string, number> } = {},
) {
  return planifierSynchroJoueurs({
    joueurs,
    existantes,
    taIdParCle: opts.ta ?? TA,
    clesSynchronisees: opts.cles ?? ['ref:100', 'ref:101'],
    equipesSupprimees: opts.supprimees ?? [],
  });
}

describe('posteTaDepuisDossier (J7)', () => {
  it.each([
    ['G', 'G'],
    ['D', 'D'],
    ['DEF', 'D'],
    ['ATT', 'A'],
    [' att ', 'A'],
    ['g', 'G'],
  ])('%s → %s, poste connu', (poste, position) => {
    expect(posteTaDepuisDossier(poste)).toEqual({ position, inconnu: false });
  });

  it.each([
    ['Gardien', 'G'],
    ['Défenseur', 'D'],
    ['Avant', 'A'],
    ['Ailier', 'A'],
    ['X', 'A'],
    ['', 'A'],
  ])('valeur historique %s → %s, comptée inconnue', (poste, position) => {
    expect(posteTaDepuisDossier(poste)).toEqual({ position, inconnu: true });
  });

  it('valeur nulle (donnée historique) → A, inconnue', () => {
    expect(posteTaDepuisDossier(null as unknown as string)).toEqual({
      position: 'A',
      inconnu: true,
    });
  });
});

describe('aPerformances (J6)', () => {
  const vide: PerformancesTaJoueur = {
    timeSlalom: 0,
    nbPortes: 0,
    timeVitesse: 0,
    timeTotal: null,
    tir1: null,
    tir2: null,
    tir3: null,
    gardienNbBut: null,
    gardienTimeAtelier: 0,
    gardienTimeVitesse: 0,
    gardienTimeTotal: 0,
    qf: null,
    df: null,
    f: null,
    v: null,
    gardienDf: null,
    gardienF: null,
    gardienV: null,
  };

  it('ligne legacy vide (zéros, NULL, "0", chaînes vides) → false', () => {
    expect(aPerformances(vide)).toBe(false);
    expect(
      aPerformances({ ...vide, timeTotal: 0, tir1: 0, qf: '0', gardienV: '  ', df: '' }),
    ).toBe(false);
  });

  it.each<keyof PerformancesTaJoueur>([
    'timeSlalom',
    'nbPortes',
    'timeVitesse',
    'timeTotal',
    'tir1',
    'tir2',
    'tir3',
    'gardienNbBut',
    'gardienTimeAtelier',
    'gardienTimeVitesse',
    'gardienTimeTotal',
  ])('entier %s > 0 → true', (col) => {
    expect(aPerformances({ ...vide, [col]: 1 })).toBe(true);
  });

  it.each<keyof PerformancesTaJoueur>(['qf', 'df', 'f', 'v', 'gardienDf', 'gardienF', 'gardienV'])(
    'résultat texte %s saisi → true',
    (col) => {
      expect(aPerformances({ ...vide, [col]: 'X' })).toBe(true);
    },
  );
});

describe('TA_JOUEUR_PERFS_VIDES (J5)', () => {
  it('suit la convention legacy : "0" pour les temps texte, 0 pour les entiers', () => {
    for (const [cle, valeur] of Object.entries(TA_JOUEUR_PERFS_VIDES)) {
      expect(valeur).toBe(cle.startsWith('temps') || cle.startsWith('gardienTemps') ? '0' : 0);
    }
    expect(aPerformances({ ...TA_JOUEUR_PERFS_VIDES, timeTotal: null, tir1: null, tir2: null, tir3: null, gardienNbBut: null, qf: null, df: null, f: null, v: null, gardienDf: null, gardienF: null, gardienV: null })).toBe(false);
  });
});

describe('planifierSynchroJoueurs', () => {
  it('base vide : crée tous les joueurs, ID continus depuis 1, équipes dans l’ordre du plan puis par numéro', () => {
    const plan = planifier([
      j('ref:101', 10, 'Roux', 'Tom', 4, 'DEF'),
      j('ref:100', 2, 'Durand', 'Léo', 7, 'ATT'),
      j('ref:100', 1, 'Petit', 'Max', 1, 'G'),
    ]);
    expect(plan.creer).toEqual([
      { id: 1, equipeId: 1, numero: 1, position: 'G', nom: 'Petit', prenom: 'Max' },
      { id: 2, equipeId: 1, numero: 7, position: 'A', nom: 'Durand', prenom: 'Léo' },
      { id: 3, equipeId: 2, numero: 4, position: 'D', nom: 'Roux', prenom: 'Tom' },
    ]);
    expect(plan).toMatchObject({ mettreAJour: [], supprimer: [], conserver: [], total: 3 });
  });

  it('ID = max(ID existant, toutes équipes) + 1, continu sur plusieurs créations', () => {
    const plan = planifier(
      [j('ref:100', 1, 'A', 'A', 1), j('ref:101', 2, 'B', 'B', 2), j('ref:101', 3, 'C', 'C', 3)],
      [l(41, 99, 'Hors', 'Plan'), l(7, 1, 'Autre', 'Joueur', { aPerformances: true })],
    );
    expect(plan.creer.map((c) => c.id)).toEqual([42, 43, 44]);
  });

  it('rapprochement par nom et prénom normalisés (casse, accents, espaces) dans la même équipe', () => {
    const plan = planifier(
      [j('ref:100', 1, '  Lefèvre ', 'Jean  Luc', 12, 'DEF')],
      [l(5, 1, 'LEFEVRE', 'jean luc', { numero: 3, position: 'A' })],
    );
    expect(plan.creer).toEqual([]);
    expect(plan.mettreAJour).toEqual([
      { id: 5, numero: 12, position: 'D', nom: 'Lefèvre', prenom: 'Jean  Luc' },
    ]);
  });

  it('jamais de rapprochement avec une ligne d’une autre équipe (même nom dans deux équipes)', () => {
    const plan = planifier(
      [j('ref:100', 1, 'Martin', 'Paul', 4), j('ref:101', 2, 'Martin', 'Paul', 9)],
      [l(5, 2, 'Martin', 'Paul', { numero: 9 })],
    );
    expect(plan.creer).toEqual([
      { id: 6, equipeId: 1, numero: 4, position: 'A', nom: 'Martin', prenom: 'Paul' },
    ]);
    expect(plan.mettreAJour).toEqual([]);
    expect(plan.supprimer).toEqual([]);
  });

  it('homonymes dans une même équipe : chaque ligne existante ne sert qu’une fois', () => {
    const plan = planifier(
      [j('ref:100', 1, 'Martin', 'Paul', 4), j('ref:100', 2, 'Martin', 'Paul', 8)],
      [l(5, 1, 'Martin', 'Paul', { numero: 4 })],
    );
    expect(plan.mettreAJour).toEqual([]);
    expect(plan.creer).toEqual([
      { id: 6, equipeId: 1, numero: 8, position: 'A', nom: 'Martin', prenom: 'Paul' },
    ]);
  });

  it('CA3 idempotence : ligne identique → aucune écriture ; total compté', () => {
    const plan = planifier(
      [j('ref:100', 1, 'Petit', 'Max', 1, 'G')],
      [l(5, 1, 'Petit', 'Max', { numero: 1, position: 'G' })],
    );
    expect(plan).toEqual({ ...planVide(), total: 1 });
  });

  it('CA3 idempotence : appliquer le plan puis replanifier donne un plan vide', () => {
    const joueurs = [
      j('ref:100', 1, 'Petit', 'Max', 1, 'G'),
      j('ref:100', 2, 'Durand', 'Léo', 7),
      j('ref:101', 3, 'Roux', 'Tom', 4, 'D'),
    ];
    const existantes = [
      l(5, 1, 'PETIT', 'max', { numero: 2 }),
      l(6, 1, 'Parti', 'X'),
    ];
    const p1 = planifier(joueurs, existantes);
    const apres: LigneTaJoueur[] = [
      ...existantes
        .filter((e) => !p1.supprimer.includes(e.id))
        .map((e) => {
          const m = p1.mettreAJour.find((x) => x.id === e.id);
          return m ? { ...e, ...m } : e;
        }),
      ...p1.creer.map((c) => ({ ...c, aPerformances: false })),
    ];
    const p2 = planifier(joueurs, apres);
    expect(p2).toEqual({ ...planVide(), total: 3 });
  });

  it('CA2 : ligne absente du dossier supprimée sans performance, conservée avec performances (comptée dans total)', () => {
    const plan = planifier(
      [j('ref:100', 1, 'Petit', 'Max', 1, 'G')],
      [
        l(5, 1, 'Petit', 'Max', { numero: 1, position: 'G' }),
        l(6, 1, 'Parti', 'Sans', { aPerformances: false }),
        l(7, 1, 'Parti', 'Avec', { aPerformances: true }),
      ],
    );
    expect(plan.supprimer).toEqual([6]);
    expect(plan.conserver).toEqual([7]);
    expect(plan.total).toBe(2);
  });

  it('équipe ref: sans joueur dans le dossier : ses lignes sans performance sont supprimées', () => {
    const plan = planifier([], [l(5, 2, 'X', 'Y'), l(6, 2, 'Z', 'W', { aPerformances: true })]);
    expect(plan.supprimer).toEqual([5]);
    expect(plan.conserver).toEqual([6]);
  });

  it('équipe supprimée par la synchro des équipes : lignes supprimées ou conservées, hors total', () => {
    const plan = planifier(
      [],
      [l(5, 9, 'A', 'B'), l(6, 9, 'C', 'D', { aPerformances: true }), l(7, 8, 'E', 'F')],
      { cles: [], supprimees: [9] },
    );
    expect(plan.supprimer).toEqual([5]);
    expect(plan.conserver).toEqual([6]);
    expect(plan.total).toBe(0);
  });

  it('J2 : lignes des équipes non synchronisées (libre:, encore référencées) jamais touchées', () => {
    const plan = planifier(
      [j('libre:9', 1, 'Invité', 'Un', 1)],
      [l(5, 3, 'Invité', 'Deux'), l(6, 4, 'Autre', 'Equipe')],
      { cles: ['ref:100'], ta: new Map([['ref:100', 1], ['libre:9', 3]]) },
    );
    expect(plan).toEqual(planVide());
  });

  it('clé sans ID ta_equipes ou équipe déjà traitée : ignorée sans erreur', () => {
    const plan = planifier(
      [j('ref:100', 1, 'A', 'B', 1), j('ref:404', 2, 'C', 'D', 2)],
      [],
      {
        cles: ['ref:100', 'ref:404', 'ref:100'],
        supprimees: [1],
      },
    );
    expect(plan.creer).toHaveLength(1);
    expect(plan.total).toBe(1);
  });

  it('compte les postes inconnus (valeurs historiques)', () => {
    const plan = planifier([j('ref:100', 1, 'A', 'B', 1, 'Gardien'), j('ref:100', 2, 'C', 'D', 2, 'ATT')]);
    expect(plan.postesInconnus).toBe(1);
    expect(plan.creer[0].position).toBe('G');
  });

  it('ordre : à numéro égal, ordre des joueurs du dossier ; listes supprimer / conserver triées', () => {
    const plan = planifier(
      [j('ref:100', 9, 'B', 'B', 5), j('ref:100', 3, 'A', 'A', 5)],
      [l(20, 1, 'X', 'X'), l(10, 1, 'Y', 'Y'), l(30, 1, 'Z', 'Z', { aPerformances: true }), l(15, 1, 'W', 'W', { aPerformances: true })],
    );
    expect(plan.creer.map((c) => c.nom)).toEqual(['A', 'B']);
    expect(plan.supprimer).toEqual([10, 20]);
    expect(plan.conserver).toEqual([15, 30]);
  });
});
