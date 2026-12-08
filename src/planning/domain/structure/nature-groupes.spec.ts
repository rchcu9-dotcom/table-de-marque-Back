import { comparerCles, EntreeNature, naturesGroupes } from './nature-groupes';

type Lien = EntreeNature['liens'][number];
const lie = (source: number, rang: number, cible: number): Lien => ({
  groupeSourceId: source,
  rangSource: rang,
  etat: 'LIE',
  groupeCibleId: cible,
});
const elimine = (source: number, rang: number): Lien => ({
  groupeSourceId: source,
  rangSource: rang,
  etat: 'ELIMINE',
  groupeCibleId: null,
});
const groupe = (
  id: number,
  phaseId: number,
  ordre: number,
  nbPlaces: number,
  formule: 'CHAMPIONNAT' | 'RONDE_SUISSE' = 'CHAMPIONNAT',
) => ({ id, phaseId, ordre, nbPlaces, formule });

/**
 * 4 poules de 3 (A=1..D=4) → demis (5, 6), tableau 5–8 (7, 8), tableau 9–12 (9, 10)
 * → finale (11, ordre max de la dernière phase), petite finale (12),
 * matchs 5–6 (13), 7–8 (14), 9–10 (15), 11–12 (16). Exemple de l'Arch §2.2.
 */
function quatrePoulesDeTrois(): EntreeNature {
  const liens: Lien[] = [];
  for (const [p, d, t, u] of [
    [1, 5, 7, 9],
    [2, 6, 8, 10],
    [3, 5, 7, 9],
    [4, 6, 8, 10],
  ]) {
    liens.push(lie(p, 1, d), lie(p, 2, t), lie(p, 3, u));
  }
  for (const [s1, s2, haut, bas] of [
    [5, 6, 11, 12],
    [7, 8, 13, 14],
    [9, 10, 15, 16],
  ]) {
    liens.push(
      lie(s1, 1, haut),
      lie(s2, 1, haut),
      lie(s1, 2, bas),
      lie(s2, 2, bas),
    );
  }
  return {
    phases: [
      { id: 100, ordre: 1 },
      { id: 200, ordre: 2 },
      { id: 300, ordre: 3 },
    ],
    groupes: [
      groupe(1, 100, 1, 3),
      groupe(2, 100, 2, 3),
      groupe(3, 100, 3, 3),
      groupe(4, 100, 4, 3),
      groupe(5, 200, 1, 2),
      groupe(6, 200, 2, 2),
      groupe(7, 200, 3, 2),
      groupe(8, 200, 4, 2),
      groupe(9, 200, 5, 2),
      groupe(10, 200, 6, 2),
      groupe(16, 300, 1, 2),
      groupe(15, 300, 2, 2),
      groupe(14, 300, 3, 2),
      groupe(13, 300, 4, 2),
      groupe(12, 300, 5, 2),
      groupe(11, 300, 6, 2),
    ],
    liens,
  };
}

describe('comparerCles', () => {
  it('compare lexicographiquement', () => {
    expect(comparerCles([1, 2], [1, 3])).toBeLessThan(0);
    expect(comparerCles([2], [1, 9])).toBeGreaterThan(0);
    expect(comparerCles([1, 2], [1, 2])).toBe(0);
  });

  it('un préfixe strict passe avant', () => {
    expect(comparerCles([1], [1, 1])).toBeLessThan(0);
    expect(comparerCles([], [1])).toBeLessThan(0);
    expect(comparerCles([1, 1], [1])).toBeGreaterThan(0);
  });
});

describe('naturesGroupes', () => {
  describe('4 poules de 3 → demis / tableau 5–8 / tableau 9–12 (Arch §2.2)', () => {
    const infos = naturesGroupes(quatrePoulesDeTrois());
    const i = (id: number) => infos.get(id)!;

    it('poules : POULE, CHAMPIONNAT, places 1 à 12', () => {
      for (const id of [1, 2, 3, 4]) {
        expect(i(id)).toEqual({
          nature: 'POULE',
          formule: 'CHAMPIONNAT',
          placeMin: 1,
          placeMax: 12,
        });
      }
    });

    it('demies : DEMI, places 1 à 4', () => {
      expect(i(5)).toEqual({
        nature: 'DEMI',
        formule: 'MATCH_UNIQUE',
        placeMin: 1,
        placeMax: 4,
      });
      expect(i(6)).toMatchObject({ nature: 'DEMI', placeMin: 1, placeMax: 4 });
    });

    it('tours de classement 5–8 et 9–12', () => {
      expect(i(7)).toMatchObject({
        nature: 'TOUR_CLASSEMENT',
        placeMin: 5,
        placeMax: 8,
      });
      expect(i(8)).toMatchObject({
        nature: 'TOUR_CLASSEMENT',
        placeMin: 5,
        placeMax: 8,
      });
      expect(i(9)).toMatchObject({
        nature: 'TOUR_CLASSEMENT',
        placeMin: 9,
        placeMax: 12,
      });
      expect(i(10)).toMatchObject({
        nature: 'TOUR_CLASSEMENT',
        placeMin: 9,
        placeMax: 12,
      });
    });

    it('finale 1–2 et petite finale 3–4', () => {
      expect(i(11)).toEqual({
        nature: 'FINALE',
        formule: 'MATCH_UNIQUE',
        placeMin: 1,
        placeMax: 2,
      });
      expect(i(12)).toMatchObject({
        nature: 'PETITE_FINALE',
        placeMin: 3,
        placeMax: 4,
      });
    });

    it('matchs de classement 5–6, 7–8, 9–10, 11–12', () => {
      expect(i(13)).toMatchObject({
        nature: 'MATCH_CLASSEMENT',
        placeMin: 5,
        placeMax: 6,
      });
      expect(i(14)).toMatchObject({
        nature: 'MATCH_CLASSEMENT',
        placeMin: 7,
        placeMax: 8,
      });
      expect(i(15)).toMatchObject({
        nature: 'MATCH_CLASSEMENT',
        placeMin: 9,
        placeMax: 10,
      });
      expect(i(16)).toMatchObject({
        nature: 'MATCH_CLASSEMENT',
        placeMin: 11,
        placeMax: 12,
      });
    });
  });

  it('poule de 8 → quarts → demis → finale : QUART / DEMI / FINALE', () => {
    // 1r1-1r8 → Q2, 1r2-1r7 → Q3, 1r3-1r6 → Q4, 1r4-1r5 → Q5 ; Q2,Q5 → D6 ; Q3,Q4 → D7 ; D6,D7 → F8.
    const e: EntreeNature = {
      phases: [
        { id: 1, ordre: 1 },
        { id: 2, ordre: 2 },
        { id: 3, ordre: 3 },
        { id: 4, ordre: 4 },
      ],
      groupes: [
        groupe(1, 1, 1, 8),
        groupe(2, 2, 1, 2),
        groupe(3, 2, 2, 2),
        groupe(4, 2, 3, 2),
        groupe(5, 2, 4, 2),
        groupe(6, 3, 1, 2),
        groupe(7, 3, 2, 2),
        groupe(8, 4, 1, 2),
      ],
      liens: [
        lie(1, 1, 2),
        lie(1, 8, 2),
        lie(1, 2, 3),
        lie(1, 7, 3),
        lie(1, 3, 4),
        lie(1, 6, 4),
        lie(1, 4, 5),
        lie(1, 5, 5),
        lie(2, 1, 6),
        lie(5, 1, 6),
        lie(3, 1, 7),
        lie(4, 1, 7),
        elimine(2, 2),
        elimine(3, 2),
        elimine(4, 2),
        elimine(5, 2),
        lie(6, 1, 8),
        lie(7, 1, 8),
        elimine(6, 2),
        elimine(7, 2),
      ],
    };
    const infos = naturesGroupes(e);
    expect(infos.get(1)).toMatchObject({
      nature: 'POULE',
      placeMin: 1,
      placeMax: 8,
    });
    for (const q of [2, 3, 4, 5]) expect(infos.get(q)?.nature).toBe('QUART');
    expect(infos.get(6)?.nature).toBe('DEMI');
    expect(infos.get(7)?.nature).toBe('DEMI');
    expect(infos.get(8)).toMatchObject({
      nature: 'FINALE',
      placeMin: 1,
      placeMax: 2,
    });
  });

  it('huitièmes : remontée de trois niveaux de rang 1', () => {
    // H1..H8 (ids 1..8) → Q (9..12) → D (13, 14) → F 15 ; les perdants sont éliminés.
    const groupes = [
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((id) => groupe(id, 1, id, 2)),
      ...[9, 10, 11, 12].map((id) => groupe(id, 2, id, 2)),
      groupe(13, 3, 1, 2),
      groupe(14, 3, 2, 2),
      groupe(15, 4, 1, 2),
    ];
    const liens: Lien[] = [];
    for (let h = 1; h <= 8; h++)
      liens.push(lie(h, 1, 9 + Math.floor((h - 1) / 2)), elimine(h, 2));
    for (let q = 9; q <= 12; q++)
      liens.push(lie(q, 1, q <= 10 ? 13 : 14), elimine(q, 2));
    liens.push(lie(13, 1, 15), lie(14, 1, 15), elimine(13, 2), elimine(14, 2));
    const infos = naturesGroupes({
      phases: [1, 2, 3, 4].map((id) => ({ id, ordre: id })),
      groupes,
      liens,
    });
    expect(infos.get(1)?.nature).toBe('HUITIEME');
    expect(infos.get(9)?.nature).toBe('QUART');
    expect(infos.get(13)?.nature).toBe('DEMI');
    expect(infos.get(15)?.nature).toBe('FINALE');
  });

  it('poule terminale (aucun lien LIE) : POULE_CLASSEMENT, places de la poule', () => {
    const infos = naturesGroupes({
      phases: [{ id: 1, ordre: 1 }],
      groupes: [groupe(1, 1, 1, 4, 'RONDE_SUISSE')],
      liens: [elimine(1, 1), elimine(1, 2), elimine(1, 3), elimine(1, 4)],
    });
    expect(infos.get(1)).toEqual({
      nature: 'POULE_CLASSEMENT',
      formule: 'RONDE_SUISSE',
      placeMin: 1,
      placeMax: 4,
    });
  });

  it("le groupe 2 places d'ordre max de la dernière phase est la finale, même seul", () => {
    const infos = naturesGroupes({
      phases: [{ id: 1, ordre: 1 }],
      groupes: [groupe(1, 1, 1, 2)],
      liens: [],
    });
    expect(infos.get(1)).toMatchObject({
      nature: 'FINALE',
      placeMin: 1,
      placeMax: 2,
    });
  });

  it("pas de finale si le dernier groupe de la dernière phase n'a pas 2 places", () => {
    const infos = naturesGroupes({
      phases: [
        { id: 1, ordre: 1 },
        { id: 2, ordre: 2 },
      ],
      groupes: [groupe(1, 1, 1, 2), groupe(2, 2, 1, 4)],
      liens: [lie(1, 1, 2), lie(1, 2, 2)],
    });
    expect(infos.get(1)?.nature).toBe('TOUR_CLASSEMENT');
    expect(infos.get(2)?.nature).toBe('POULE_CLASSEMENT');
  });

  it('un terminal 2 places alimenté par des rangs 2 hors demis est un MATCH_CLASSEMENT', () => {
    // Deux poules de 3 : les 1ers en finale, les 2es dans un match terminal hors tableau.
    const infos = naturesGroupes({
      phases: [
        { id: 1, ordre: 1 },
        { id: 2, ordre: 2 },
      ],
      groupes: [
        groupe(1, 1, 1, 3),
        groupe(2, 1, 2, 3),
        groupe(3, 2, 1, 2),
        groupe(4, 2, 2, 2),
      ],
      liens: [
        lie(1, 1, 4),
        lie(2, 1, 4),
        lie(1, 2, 3),
        lie(2, 2, 3),
        elimine(1, 3),
        elimine(2, 3),
      ],
    });
    expect(infos.get(4)).toMatchObject({
      nature: 'FINALE',
      placeMin: 1,
      placeMax: 2,
    });
    expect(infos.get(3)).toMatchObject({
      nature: 'MATCH_CLASSEMENT',
      placeMin: 3,
      placeMax: 4,
    });
    // Les deux 3es sont éliminés avec la même clé : classe partagée 5–6.
    expect(infos.get(1)).toMatchObject({
      nature: 'POULE',
      placeMin: 1,
      placeMax: 6,
    });
  });

  describe('places indéterminées ⇒ toutes à null', () => {
    it('un lien NON_DEFINI', () => {
      const e = quatrePoulesDeTrois();
      e.liens.push({
        groupeSourceId: 16,
        rangSource: 1,
        etat: 'NON_DEFINI',
        groupeCibleId: null,
      });
      const infos = naturesGroupes(e);
      for (const v of infos.values()) {
        expect(v.placeMin).toBeNull();
        expect(v.placeMax).toBeNull();
      }
      // La nature reste calculée.
      expect(infos.get(11)?.nature).toBe('FINALE');
    });

    it("effectif incohérent (une place de groupe que rien n'alimente)", () => {
      const e = quatrePoulesDeTrois();
      // Le 3e de la poule A est éliminé : le tableau 9–12 (groupe 9) n'a plus qu'une
      // entrée pour 2 places → 13 sorties terminales pour 12 équipes.
      const idx = e.liens.findIndex(
        (l) => l.groupeSourceId === 1 && l.rangSource === 3,
      );
      e.liens[idx] = elimine(1, 3);
      const infos = naturesGroupes(e);
      expect([...infos.values()].every((v) => v.placeMin === null)).toBe(true);
    });

    it('un cycle dans les liens', () => {
      const infos = naturesGroupes({
        phases: [{ id: 1, ordre: 1 }],
        groupes: [groupe(1, 1, 1, 3), groupe(2, 1, 2, 3)],
        liens: [lie(1, 1, 2), lie(2, 1, 1)],
      });
      expect(infos.get(1)?.placeMin).toBeNull();
      expect(infos.get(2)?.placeMin).toBeNull();
    });
  });

  it('un lien en doublon sur (source, rang) : le premier fait foi', () => {
    const infos = naturesGroupes({
      phases: [
        { id: 1, ordre: 1 },
        { id: 2, ordre: 2 },
      ],
      groupes: [groupe(1, 1, 1, 2), groupe(2, 2, 1, 2), groupe(3, 2, 2, 2)],
      liens: [lie(1, 1, 3), lie(1, 1, 2)],
    });
    // 1 → 3 (finale) par son rang 1 : DEMI ; 2 n'a aucun entrant.
    expect(infos.get(1)?.nature).toBe('DEMI');
    expect(infos.get(3)?.nature).toBe('FINALE');
  });

  it('ignore les liens vers ou depuis un groupe inconnu', () => {
    const infos = naturesGroupes({
      phases: [{ id: 1, ordre: 1 }],
      groupes: [groupe(1, 1, 1, 3)],
      liens: [lie(1, 1, 999), lie(999, 1, 1)],
    });
    expect(infos.get(1)).toMatchObject({
      nature: 'POULE_CLASSEMENT',
      placeMin: 1,
      placeMax: 3,
    });
  });

  it('aucune phase : aucune finale, natures de repli', () => {
    const infos = naturesGroupes({
      phases: [],
      groupes: [groupe(1, 1, 1, 2)],
      liens: [],
    });
    expect(infos.get(1)?.nature).toBe('MATCH_CLASSEMENT');
  });
});
