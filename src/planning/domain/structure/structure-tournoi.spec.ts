import {
  construireStructure,
  EntreeGraphe,
  EntreeJour,
  EntreeStructure,
  joursStructure,
} from './structure-tournoi';

/**
 * Spec tournoi-5v5-selon-formule-sportive §3.3 / CA11 (Arch A3) : la structure publique
 * expose, par groupe du graphe, `nature`, `formule`, `nbPlaces`, `placeMin`, `placeMax`
 * et le `code` du rattachement ; rien avant publication (règle D3).
 */

const minuitUtc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const heure = (iso: string, hhmm: string) =>
  new Date(`${iso}T${hhmm}:00+02:00`);

function jourEdition(id: number, numeroJour: number, date: string): EntreeJour {
  return {
    id,
    numeroJour,
    date: minuitUtc(date),
    heureDebut: heure(date, '08:00'),
    heureFin: heure(date, '20:00'),
    typeJournee: '5v5',
  };
}

const JOURS: EntreeJour[] = [
  // Volontairement dans le désordre : la structure trie par numéro.
  jourEdition(502, 2, '2027-05-16'),
  jourEdition(501, 1, '2027-05-15'),
];

/** 4 poules de 3 (J1) → 2 demis, petite finale, finale (J2). Ids de groupe = 10.., phases 1 et 2. */
function grapheCA1(): EntreeGraphe {
  const poules = [11, 12, 13, 14];
  return {
    phases: [
      { id: 2, nom: 'Tableau final', ordre: 2, editionJourIds: [502] },
      { id: 1, nom: 'Phase de poules', ordre: 1, editionJourIds: [501, 999] },
    ],
    groupes: [
      ...poules.map((id, i) => ({
        id,
        phaseId: 1,
        nom: `Groupe ${i + 1}`,
        ordre: i + 1,
        nbPlaces: 3,
        formule: 'CHAMPIONNAT' as const,
      })),
      {
        id: 21,
        phaseId: 2,
        nom: 'Demi 1',
        ordre: 1,
        nbPlaces: 2,
        formule: 'CHAMPIONNAT',
      },
      {
        id: 22,
        phaseId: 2,
        nom: 'Demi 2',
        ordre: 2,
        nbPlaces: 2,
        formule: 'CHAMPIONNAT',
      },
      {
        id: 24,
        phaseId: 2,
        nom: 'Match pour le bronze',
        ordre: 3,
        nbPlaces: 2,
        formule: 'CHAMPIONNAT',
      },
      {
        id: 23,
        phaseId: 2,
        nom: 'Grande finale',
        ordre: 4,
        nbPlaces: 2,
        formule: 'CHAMPIONNAT',
      },
    ],
    liens: [
      // Poules : 1er → demis, 2e et 3e éliminés.
      { groupeSourceId: 11, rangSource: 1, etat: 'LIE', groupeCibleId: 21 },
      { groupeSourceId: 12, rangSource: 1, etat: 'LIE', groupeCibleId: 22 },
      { groupeSourceId: 13, rangSource: 1, etat: 'LIE', groupeCibleId: 21 },
      { groupeSourceId: 14, rangSource: 1, etat: 'LIE', groupeCibleId: 22 },
      ...poules.flatMap((id) => [
        {
          groupeSourceId: id,
          rangSource: 2,
          etat: 'ELIMINE' as const,
          groupeCibleId: null,
        },
        {
          groupeSourceId: id,
          rangSource: 3,
          etat: 'ELIMINE' as const,
          groupeCibleId: null,
        },
      ]),
      { groupeSourceId: 21, rangSource: 1, etat: 'LIE', groupeCibleId: 23 },
      { groupeSourceId: 22, rangSource: 1, etat: 'LIE', groupeCibleId: 23 },
      { groupeSourceId: 21, rangSource: 2, etat: 'LIE', groupeCibleId: 24 },
      { groupeSourceId: 22, rangSource: 2, etat: 'LIE', groupeCibleId: 24 },
      {
        groupeSourceId: 23,
        rangSource: 1,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 23,
        rangSource: 2,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 24,
        rangSource: 1,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
      {
        groupeSourceId: 24,
        rangSource: 2,
        etat: 'ELIMINE',
        groupeCibleId: null,
      },
    ],
  };
}

function entree(partial: Partial<EntreeStructure> = {}): EntreeStructure {
  return {
    edition: {
      id: 27,
      etape: 'TOURNOI_DEMARRE',
      affichagePlanningPublic: false,
      dureeMatchPouleMin: 20,
      dureeMatchFinalMin: 25,
    },
    jours: JOURS,
    matchs: [
      { numMatch: 1, dateHeure: heure('2027-05-15', '09:00') },
      { numMatch: 40, dateHeure: heure('2027-05-16', '14:00') },
    ],
    activites: [],
    creneauxAffectes: [],
    graphe: grapheCA1(),
    codesParGroupe: new Map([
      [11, 'A'],
      [12, 'B'],
      [13, 'C'],
      [14, 'D'],
    ]),
    legacy: null,
    ...partial,
  };
}

describe('construireStructure — graphe enrichi (CA11)', () => {
  it('phases triées par ordre, jours de la phase triés et ids inconnus ignorés', () => {
    const s = construireStructure(entree());
    expect(s.planningPublie).toBe(true);
    expect(s.phases.map((p) => [p.id, p.nom, p.jours])).toEqual([
      [1, 'Phase de poules', ['J1']],
      [2, 'Tableau final', ['J2']],
    ]);
    expect(s.jours.map((j) => [j.code, j.date, j.libelle])).toEqual([
      ['J1', '2027-05-15', 'Samedi'],
      ['J2', '2027-05-16', 'Dimanche'],
    ]);
  });

  it('chaque groupe expose nature, formule, nbPlaces, placeMin, placeMax et le code du rattachement', () => {
    const s = construireStructure(entree());
    const poules = s.phases[0].groupes;
    expect(poules[0]).toEqual({
      id: 11,
      nom: 'Groupe 1',
      ordre: 1,
      code: 'A',
      nature: 'POULE',
      formule: 'CHAMPIONNAT',
      nbPlaces: 3,
      placeMin: 1,
      placeMax: 12,
    });
    const finales = s.phases[1].groupes;
    // Ordre = groupe.ordre ; titre = nom de l'organisateur ; pas de code pour un match unique.
    expect(
      finales.map((g) => [
        g.nom,
        g.nature,
        g.formule,
        g.placeMin,
        g.placeMax,
        g.code,
      ]),
    ).toEqual([
      ['Demi 1', 'DEMI', 'MATCH_UNIQUE', 1, 4, null],
      ['Demi 2', 'DEMI', 'MATCH_UNIQUE', 1, 4, null],
      ['Match pour le bronze', 'PETITE_FINALE', 'MATCH_UNIQUE', 3, 4, null],
      ['Grande finale', 'FINALE', 'MATCH_UNIQUE', 1, 2, null],
    ]);
    expect(finales.every((g) => g.nbPlaces === 2)).toBe(true);
  });

  it('sans rattachement (édition confirmée avant la feature) : code null, nature toujours calculée', () => {
    const s = construireStructure(entree({ codesParGroupe: new Map() }));
    expect(s.phases[0].groupes.map((g) => g.code)).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(s.phases[0].groupes[0].nature).toBe('POULE');
  });

  it('ronde suisse de ≥ 3 places : formule RONDE_SUISSE conservée (CA2)', () => {
    const g = grapheCA1();
    g.groupes = g.groupes.map((x) =>
      x.id === 12 ? { ...x, formule: 'RONDE_SUISSE' as const } : x,
    );
    const s = construireStructure(entree({ graphe: g }));
    const groupe2 = s.phases[0].groupes.find((x) => x.id === 12)!;
    expect(groupe2.formule).toBe('RONDE_SUISSE');
    expect(groupe2.nature).toBe('POULE');
  });

  it('compétitions : 5v5 sur les jours où il a des matchs, durées de l’édition ; 3v3 si NUM_MATCH > 100', () => {
    const s = construireStructure(
      entree({
        matchs: [
          { numMatch: 1, dateHeure: heure('2027-05-15', '09:00') },
          { numMatch: 101, dateHeure: heure('2027-05-16', '10:00') },
          // Hors des jours de l'édition : ignoré pour les jours.
          { numMatch: 2, dateHeure: heure('2027-06-01', '10:00') },
        ],
      }),
    );
    expect(s.competitions).toEqual([
      {
        type: '5v5',
        dureeMatchMin: 20,
        dureeMatchFinaleMin: 25,
        jours: ['J1'],
      },
      {
        type: '3v3',
        dureeMatchMin: 30,
        dureeMatchFinaleMin: null,
        jours: ['J2'],
      },
    ]);
  });

  it('activités : seules celles qui ont des créneaux affectés ; challenge détecté par libellé', () => {
    const s = construireStructure(
      entree({
        activites: [
          { id: 3, label: 'Défi Challenge Vitesse', dureeParEquipeMin: 40 },
          { id: 1, label: 'Repas', dureeParEquipeMin: 45 },
          { id: 2, label: 'Photo', dureeParEquipeMin: 10 },
        ],
        creneauxAffectes: [
          { activiteId: 1, date: minuitUtc('2027-05-16') },
          { activiteId: 1, date: minuitUtc('2027-05-15') },
          { activiteId: 3, date: minuitUtc('2027-05-15') },
        ],
      }),
    );
    expect(s.activites).toEqual([
      { id: 1, label: 'Repas', dureeParEquipeMin: 45, jours: ['J1', 'J2'] },
      {
        id: 3,
        label: 'Défi Challenge Vitesse',
        dureeParEquipeMin: 40,
        jours: ['J1'],
      },
    ]);
    expect(s.challenge).toBe(true);
  });

  it('ni graphe ni legacy : aucune phase', () => {
    expect(construireStructure(entree({ graphe: null })).phases).toEqual([]);
  });
});

describe('construireStructure — publication (D3, CA11)', () => {
  it.each([
    ['INSCRIPTIONS_OUVERTES', false],
    ['CLOTUREE', false],
  ])(
    'étape %s, affichage public %s : rien ne fuit hors des jours',
    (etape, affichage) => {
      const e = entree();
      const s = construireStructure({
        ...e,
        edition: { ...e.edition, etape, affichagePlanningPublic: affichage },
      });
      expect(s).toEqual({
        editionId: 27,
        planningPublie: false,
        challenge: false,
        jours: expect.any(Array),
        competitions: [],
        activites: [],
        phases: [],
        matchsParEquipe: null,
      });
      expect(s.jours).toHaveLength(2);
    },
  );

  it('CLOTUREE avec affichage public : structure complète', () => {
    const e = entree();
    const s = construireStructure({
      ...e,
      edition: {
        ...e.edition,
        etape: 'CLOTUREE',
        affichagePlanningPublic: true,
      },
    });
    expect(s.planningPublie).toBe(true);
    expect(s.phases).toHaveLength(2);
  });
});

describe('construireStructure — matchs par équipe (ux-infos-coherence-avec-formule, D1)', () => {
  it('graphe CA1 sans matchs générés : poule de 3 (2 matchs), puis demi et finale pour le 1er → 2 à 4', () => {
    expect(construireStructure(entree()).matchsParEquipe).toEqual({
      min: 2,
      max: 4,
    });
  });

  it('matchs générés : décompte réel des groupes (planning_match_groupes)', () => {
    // Groupe 1 en aller-retour : 6 matchs pour 3 équipes → 4 matchs chacune.
    const s = construireStructure(
      entree({ matchsParGroupe: new Map([[11, 6]]) }),
    );
    expect(s.matchsParEquipe).toEqual({ min: 2, max: 6 });
  });

  it('sans graphe : null', () => {
    expect(
      construireStructure(entree({ graphe: null })).matchsParEquipe,
    ).toBeNull();
  });

  it('planning non publié : null, même avec un graphe', () => {
    const e = entree();
    const s = construireStructure({
      ...e,
      edition: { ...e.edition, etape: 'INSCRIPTIONS_OUVERTES' },
    });
    expect(s.matchsParEquipe).toBeNull();
  });
});

describe('construireStructure — repli legacy 2026', () => {
  const legacy = {
    equipes: [],
    matchs: [{ numMatch: 1, dateHeure: heure('2026-05-23', '09:00') }],
  };

  it('sans graphe, édition legacy : phases legacy, champs de nature à null', () => {
    const s = construireStructure(
      entree({ graphe: null, legacy, codesParGroupe: new Map() }),
    );
    expect(s.phases.map((p) => p.nom)).toEqual([
      'Brassage',
      'Qualification',
      'Finales',
    ]);
    const groupes = s.phases.flatMap((p) => p.groupes);
    expect(groupes.length).toBeGreaterThan(0);
    for (const g of groupes) {
      expect(g).toMatchObject({
        nature: null,
        formule: null,
        nbPlaces: null,
        placeMin: null,
        placeMax: null,
      });
    }
  });

  it('jours : ceux de l’édition, sinon reconstruits par le legacy, sinon aucun', () => {
    expect(joursStructure(JOURS, legacy).map((j) => j.code)).toEqual([
      'J1',
      'J2',
    ]);
    expect(joursStructure([], legacy).map((j) => j.date)).toEqual([
      '2026-05-23',
    ]);
    expect(joursStructure([], null)).toEqual([]);
  });
});
