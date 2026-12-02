import {
  EquipeAEquilibrer,
  PouleCapacite,
  ResultatEquilibrage,
  proposerRepartition,
} from './equilibrage-poules';
import {
  EQUIPES_REF_2027,
  FINALISTES_PRECEDENTS_2027,
  GROUPE_A_2027,
  GROUPE_B_2027,
  placeId2027,
} from '../../application/services/__fixtures__/planning.fixtures';

const IDF = 'Île-de-France';

function equipes2027(
  tetesDeSerie: number[] = FINALISTES_PRECEDENTS_2027,
): EquipeAEquilibrer[] {
  return EQUIPES_REF_2027.map((e) => ({
    cle: `ref:${e.id}`,
    nom: e.nom,
    groupeRegional: e.groupeRegional,
    rangPrecedent: tetesDeSerie.includes(e.id)
      ? tetesDeSerie.indexOf(e.id) + 1
      : null,
  }));
}

function poule(
  groupeId: number,
  nb: number,
  figees: [number, string][] = [],
): PouleCapacite {
  return {
    groupeId,
    nom: `Poule ${groupeId}`,
    placeIds: Array.from({ length: nb }, (_, i) =>
      placeId2027(groupeId, i + 1),
    ),
    figees: new Map(figees),
  };
}

const poules2027 = (
  figeesA: [number, string][] = [],
  figeesB: [number, string][] = [],
) => [poule(GROUPE_A_2027, 6, figeesA), poule(GROUPE_B_2027, 6, figeesB)];

/** groupeId de chaque clé placée. */
function groupeDe(
  r: ResultatEquilibrage,
  poules: PouleCapacite[],
): Map<string, number> {
  const groupeParPlace = new Map<number, number>();
  for (const p of poules)
    for (const id of p.placeIds) groupeParPlace.set(id, p.groupeId);
  return new Map(
    r.affectations.map((a) => [a.cle, groupeParPlace.get(a.placeId)!]),
  );
}

function compter(
  r: ResultatEquilibrage,
  poules: PouleCapacite[],
  cles: string[],
) {
  const g = groupeDe(r, poules);
  return poules.map((p) => cles.filter((c) => g.get(c) === p.groupeId).length);
}

const clesRegion = (region: string) =>
  EQUIPES_REF_2027.filter((e) => e.groupeRegional === region).map(
    (e) => `ref:${e.id}`,
  );

function assertAffectationsValides(
  r: ResultatEquilibrage,
  poules: PouleCapacite[],
) {
  const placesConnues = new Set(poules.flatMap((p) => p.placeIds));
  const placeIds = r.affectations.map((a) => a.placeId);
  const cles = r.affectations.map((a) => a.cle);
  expect(new Set(placeIds).size).toBe(placeIds.length); // une équipe par place
  expect(new Set(cles).size).toBe(cles.length); // une place par équipe
  for (const id of placeIds) expect(placesConnues.has(id)).toBe(true);
}

describe('proposerRepartition — équilibrage des poules (A9)', () => {
  describe('cas 2027 (critère 3)', () => {
    const poules = poules2027();
    const r = proposerRepartition(equipes2027(), poules, 2);

    it('place les 12 équipes, sans avertissement', () => {
      assertAffectationsValides(r, poules);
      expect(r.affectations).toHaveLength(12);
      expect(r.nonPlacees).toEqual([]);
      expect(r.avertissements).toEqual([]);
    });

    it('répartit les 5 franciliens en 3 et 2', () => {
      expect(compter(r, poules, clesRegion(IDF)).sort()).toEqual([2, 3]);
      const rep = r.repartitionRegionale[IDF];
      expect(Object.values(rep).sort()).toEqual([2, 3]);
    });

    it('sépare les deux finalistes de l’édition précédente (serpentin : n°1 en A, n°2 en B)', () => {
      const g = groupeDe(r, poules);
      expect(g.get('ref:1')).toBe(GROUPE_A_2027);
      expect(g.get('ref:7')).toBe(GROUPE_B_2027);
      expect(r.tetesDeSerie).toEqual([
        { cle: 'ref:1', groupeId: GROUPE_A_2027 },
        { cle: 'ref:7', groupeId: GROUPE_B_2027 },
      ]);
    });

    it('répartit aussi les 2 bretons en 1 et 1', () => {
      expect(compter(r, poules, clesRegion('Bretagne'))).toEqual([1, 1]);
    });

    it('chaque poule est pleine (6 + 6)', () => {
      expect(
        compter(
          r,
          poules,
          equipes2027().map((e) => e.cle),
        ),
      ).toEqual([6, 6]);
    });
  });

  describe('déterminisme à graine fixe (critère 6)', () => {
    it('même graine → même résultat, indépendamment de l’ordre d’entrée', () => {
      const a = proposerRepartition(equipes2027(), poules2027(), 77);
      const b = proposerRepartition(
        [...equipes2027()].reverse(),
        poules2027(),
        77,
      );
      expect(b).toEqual(a);
    });

    it('graines différentes → répartitions différentes, toutes aussi bien équilibrées', () => {
      const signatures = new Set<string>();
      for (let graine = 1; graine <= 20; graine++) {
        const poules = poules2027();
        const r = proposerRepartition(equipes2027(), poules, graine);
        assertAffectationsValides(r, poules);
        expect(compter(r, poules, clesRegion(IDF)).sort()).toEqual([2, 3]);
        expect(compter(r, poules, clesRegion('Bretagne'))).toEqual([1, 1]);
        const g = groupeDe(r, poules);
        expect(g.get('ref:1')).not.toBe(g.get('ref:7'));
        expect(r.avertissements).toEqual([]);
        signatures.add(
          JSON.stringify(
            [...r.affectations].sort((x, y) => x.placeId - y.placeId),
          ),
        );
      }
      expect(signatures.size).toBeGreaterThan(1);
    });
  });

  describe('places figées (conserverAffectationsExistantes)', () => {
    it('ne déplace pas les équipes figées et équilibre le reste autour', () => {
      const figeesA: [number, string][] = [
        [101, 'ref:2'], // Champigny (IDF)
        [102, 'ref:3'], // Les Volants (IDF)
      ];
      const poules = poules2027(figeesA);
      const r = proposerRepartition(equipes2027([]), poules, 5);
      assertAffectationsValides(r, poules);
      expect(r.affectations).toEqual(
        expect.arrayContaining([
          { placeId: 101, cle: 'ref:2' },
          { placeId: 102, cle: 'ref:3' },
        ]),
      );
      // 2 IDF figés en A : les 3 autres vont 1 en A / 2 en B → 3 et 2.
      expect(compter(r, poules, clesRegion(IDF)).sort()).toEqual([2, 3]);
      expect(r.affectations).toHaveLength(12);
    });

    it('avertit quand les places figées empêchent l’équilibre régional', () => {
      const figeesA: [number, string][] = [
        [101, 'ref:1'],
        [102, 'ref:2'],
        [103, 'ref:3'],
        [104, 'ref:7'],
      ];
      const poules = poules2027(figeesA);
      const r = proposerRepartition(equipes2027([]), poules, 5);
      expect(compter(r, poules, clesRegion(IDF))).toEqual([4, 1]);
      expect(r.avertissements.some((a) => a.includes(IDF))).toBe(true);
    });

    it('une équipe figée qui n’est pas dans la liste des équipes reste en place', () => {
      const poules = [
        poule(GROUPE_A_2027, 2, [[101, 'libre:101']]),
        poule(GROUPE_B_2027, 1),
      ];
      const r = proposerRepartition(
        [
          {
            cle: 'ref:1',
            nom: 'Meudon',
            groupeRegional: null,
            rangPrecedent: null,
          },
          {
            cle: 'ref:2',
            nom: 'Champigny',
            groupeRegional: null,
            rangPrecedent: null,
          },
        ],
        poules,
        1,
      );
      expect(r.affectations).toContainEqual({ placeId: 101, cle: 'libre:101' });
      expect(r.affectations).toHaveLength(3);
    });
  });

  it('plus d’équipes que de places : avertissement et équipe non placée', () => {
    const equipes = [
      ...equipes2027([]),
      {
        cle: 'ref:13',
        nom: 'Angers',
        groupeRegional: null,
        rangPrecedent: null,
      },
    ];
    const poules = poules2027();
    const r = proposerRepartition(equipes, poules, 3);
    assertAffectationsValides(r, poules);
    expect(r.affectations).toHaveLength(12);
    expect(r.nonPlacees).toHaveLength(1);
    expect(r.avertissements[0]).toContain('13 équipes pour 12 places');
  });

  it('poules de tailles inégales : chaque poule est remplie à sa capacité', () => {
    const poules = [poule(1, 4), poule(2, 3)];
    const equipes: EquipeAEquilibrer[] = Array.from({ length: 7 }, (_, i) => ({
      cle: `ref:${i + 1}`,
      nom: `E${i + 1}`,
      groupeRegional: i < 3 ? 'Nord' : null,
      rangPrecedent: null,
    }));
    const r = proposerRepartition(equipes, poules, 11);
    assertAffectationsValides(r, poules);
    expect(
      compter(
        r,
        poules,
        equipes.map((e) => e.cle),
      ),
    ).toEqual([4, 3]);
    expect(
      Math.abs(
        compter(r, poules, ['ref:1', 'ref:2', 'ref:3']).reduce((a, b) => a - b),
      ),
    ).toBe(1);
  });

  it('sans groupe régional : répartition simple, pas de compteur régional', () => {
    const equipes = equipes2027([]).map((e) => ({
      ...e,
      groupeRegional: null,
    }));
    const poules = poules2027();
    const r = proposerRepartition(equipes, poules, 8);
    expect(r.affectations).toHaveLength(12);
    expect(r.repartitionRegionale).toEqual({});
    expect(r.avertissements).toEqual([]);
  });

  it('un groupe régional vide ou blanc vaut « sans région »', () => {
    const equipes: EquipeAEquilibrer[] = [
      { cle: 'ref:1', nom: 'A', groupeRegional: '   ', rangPrecedent: null },
      { cle: 'ref:2', nom: 'B', groupeRegional: '', rangPrecedent: null },
    ];
    const r = proposerRepartition(equipes, [poule(1, 1), poule(2, 1)], 1);
    expect(r.repartitionRegionale).toEqual({});
    expect(r.affectations).toHaveLength(2);
  });

  it('serpentin sur 3 poules : 1→A, 2→B, 3→C, 4→C, 5→B, 6→A', () => {
    const poules = [poule(1, 2), poule(2, 2), poule(3, 2)];
    const equipes: EquipeAEquilibrer[] = Array.from({ length: 6 }, (_, i) => ({
      cle: `ref:${i + 1}`,
      nom: `T${i + 1}`,
      groupeRegional: null,
      rangPrecedent: i + 1,
    }));
    const r = proposerRepartition(equipes, poules, 1);
    expect(r.tetesDeSerie.map((t) => t.groupeId)).toEqual([1, 2, 3, 3, 2, 1]);
  });

  it('serpentin : une poule pleine est sautée, toutes les têtes de série sont placées', () => {
    const poules = [poule(1, 1), poule(2, 3)];
    const equipes: EquipeAEquilibrer[] = Array.from({ length: 4 }, (_, i) => ({
      cle: `ref:${i + 1}`,
      nom: `T${i + 1}`,
      groupeRegional: null,
      rangPrecedent: i + 1,
    }));
    const r = proposerRepartition(equipes, poules, 1);
    expect(r.tetesDeSerie).toHaveLength(4);
    expect(r.tetesDeSerie.filter((t) => t.groupeId === 1)).toEqual([
      { cle: 'ref:1', groupeId: 1 },
    ]);
    expect(r.nonPlacees).toEqual([]);
  });

  it('les têtes de série ne sont jamais déplacées par la passe d’échanges', () => {
    // Deux têtes de série franciliennes en A et B ; le reste doit s'équilibrer autour.
    const equipes = equipes2027([1, 7]);
    for (let graine = 1; graine <= 10; graine++) {
      const poules = poules2027();
      const r = proposerRepartition(equipes, poules, graine);
      const g = groupeDe(r, poules);
      expect(g.get('ref:1')).toBe(GROUPE_A_2027);
      expect(g.get('ref:7')).toBe(GROUPE_B_2027);
    }
  });

  it('aucune poule : toutes les équipes sont non placées, avec un avertissement', () => {
    const r = proposerRepartition(equipes2027([]), [], 1);
    expect(r.affectations).toEqual([]);
    expect(r.nonPlacees).toHaveLength(12);
    expect(r.avertissements).toHaveLength(1);
  });

  it('aucune poule et aucune équipe : pas d’avertissement', () => {
    expect(proposerRepartition([], [], 1).avertissements).toEqual([]);
  });

  it('noms des équipes non placées dans l’avertissement', () => {
    const r = proposerRepartition(
      [
        {
          cle: 'ref:1',
          nom: 'Meudon',
          groupeRegional: null,
          rangPrecedent: null,
        },
        { cle: 'ref:2', nom: 'Brest', groupeRegional: null, rangPrecedent: 1 },
      ],
      [poule(1, 1)],
      1,
    );
    // Brest (tête de série) prend l'unique place ; Meudon reste dehors.
    expect(r.affectations).toEqual([
      { placeId: placeId2027(1, 1), cle: 'ref:2' },
    ]);
    expect(r.avertissements[0]).toContain('Meudon');
  });
});
