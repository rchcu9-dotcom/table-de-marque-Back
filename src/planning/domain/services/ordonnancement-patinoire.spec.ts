import {
  comparerLeximin,
  etapesDuJour,
  ORDRES_MAX,
  ordonnancerJour,
  placerFile,
  ReglesOrdonnancement,
  RencontreAOrdonnancer,
} from './ordonnancement-patinoire';

/** Instants UTC fixes : le module n'additionne que des minutes (O1). */
const DEBUT = new Date('2027-05-29T09:00:00.000Z');
const hh = (d: Date) => d.toISOString().slice(11, 16);

const REGLES: ReglesOrdonnancement = {
  nbPatinoires: 1,
  dureeSurfacageMin: 20,
  surfacageTousLesNMatchs: 4,
  surfacageAvantFinale: false,
  delaiClotureClassementMin: 0,
  dureeInterMatchMin: 0,
};
const regles = (over: Partial<ReglesOrdonnancement> = {}) => ({
  ...REGLES,
  ...over,
});

let compteur = 0;
/** Rencontre de test : poule par défaut, refs réelles. */
function r(
  a: string,
  b: string,
  over: Partial<Omit<RencontreAOrdonnancer, 'participants'>> & {
    sourceA?: number | null;
    sourceB?: number | null;
  } = {},
): RencontreAOrdonnancer {
  const { sourceA = null, sourceB = null, ...reste } = over;
  return {
    cle: `k${compteur++}`,
    phaseOrdre: 1,
    groupeId: 1,
    groupeOrdre: 1,
    estPoule: true,
    tour: 0,
    dureeMin: 27,
    estFinale: false,
    ...reste,
    participants: [
      { ref: a, groupeSourceId: sourceA },
      { ref: b, groupeSourceId: sourceB },
    ],
  };
}

/** Match unique alimenté par les groupes `sA` et `sB`. */
function unique(
  nom: string,
  groupeId: number,
  groupeOrdre: number,
  sA: number,
  sB: number,
  over: Partial<RencontreAOrdonnancer> = {},
) {
  return r(`${nom}-1`, `${nom}-2`, {
    groupeId,
    groupeOrdre,
    phaseOrdre: 2,
    estPoule: false,
    dureeMin: 33,
    sourceA: sA,
    sourceB: sB,
    ...over,
  });
}

/** n matchs de poule sans équipe commune (aucune contrainte de repos). */
function serie(n: number, over: Partial<RencontreAOrdonnancer> = {}) {
  return Array.from({ length: n }, (_, i) => r(`x${i}`, `y${i}`, over));
}

describe('etapesDuJour (O4)', () => {
  it('phases par ordre, un tour de poule par étape, groupes entrelacés A, B, A, B', () => {
    const a0 = r('a1', 'a2', { groupeId: 12, groupeOrdre: 1, tour: 0 });
    const a1 = r('a3', 'a4', { groupeId: 12, groupeOrdre: 1, tour: 0 });
    const b0 = r('b1', 'b2', { groupeId: 13, groupeOrdre: 2, tour: 0 });
    const b1 = r('b3', 'b4', { groupeId: 13, groupeOrdre: 2, tour: 0 });
    const a2 = r('a1', 'a3', { groupeId: 12, groupeOrdre: 1, tour: 1 });
    const phase2 = unique('d1', 14, 1, 12, 13);
    // Mélange entre groupes ; à l'intérieur d'un groupe, l'ordre d'entrée est l'ordre canonique.
    const etapes = etapesDuJour([phase2, b0, a2, a0, b1, a1]);
    expect(etapes.map((e) => e.map((x) => x.cle))).toEqual([
      [a0.cle, b0.cle, a1.cle, b1.cle],
      [a2.cle],
      [phase2.cle],
    ]);
  });

  it('groupes d’effectifs inégaux : le reste en fin d’étape', () => {
    const a = [
      r('a1', 'a2', { groupeId: 1 }),
      r('a3', 'a4', { groupeId: 1 }),
      r('a5', 'a6', { groupeId: 1 }),
    ];
    const b = [r('b1', 'b2', { groupeId: 2, groupeOrdre: 2 })];
    const [etape] = etapesDuJour([...a, ...b]);
    expect(etape.map((x) => x.groupeId)).toEqual([1, 2, 1, 1]);
  });

  it('matchs uniques par niveau de dépendance interne à la phase, finale extraite en dernier', () => {
    const d1 = unique('d1', 14, 1, 12, 13);
    const d2 = unique('d2', 15, 2, 13, 12);
    const petite = unique('pf', 20, 3, 14, 15);
    const finale = unique('f', 21, 4, 14, 15, { estFinale: true });
    const etapes = etapesDuJour([finale, petite, d2, d1]);
    expect(etapes.map((e) => e.map((x) => x.cle))).toEqual([
      [d1.cle, d2.cle],
      [petite.cle],
      [finale.cle],
    ]);
  });

  it('journée vide : aucune étape', () => {
    expect(etapesDuJour([])).toEqual([]);
  });
});

describe('placerFile — surfaçages (O8)', () => {
  it('N = 1 (NULL résolu) : un surfaçage entre chaque match, jamais après le dernier', () => {
    const { matchs, surfacages } = placerFile(
      serie(3),
      DEBUT,
      regles({ surfacageTousLesNMatchs: 1 }),
    );
    expect(matchs.map((m) => hh(m.debut))).toEqual(['09:00', '09:47', '10:34']);
    expect(surfacages.map((s) => [hh(s.debut), hh(s.fin), s.motif])).toEqual([
      ['09:27', '09:47', 'BLOC'],
      ['10:14', '10:34', 'BLOC'],
    ]);
  });

  it('N = 4 : surfaçage après chaque bloc de 4, matchs enchaînés sans trou', () => {
    const { matchs, surfacages } = placerFile(serie(9), DEBUT, regles());
    expect(matchs.map((m) => hh(m.debut))).toEqual([
      '09:00',
      '09:27',
      '09:54',
      '10:21',
      '11:08',
      '11:35',
      '12:02',
      '12:29',
      '13:16',
    ]);
    expect(surfacages.map((s) => hh(s.debut))).toEqual(['10:48', '12:56']);
    expect(
      surfacages.every((s) => s.motif === 'BLOC' && s.patinoire === 1),
    ).toBe(true);
  });

  it('exactement N matchs : aucun surfaçage en fin de journée', () => {
    expect(placerFile(serie(4), DEBUT, regles()).surfacages).toEqual([]);
  });

  it('battement inter-match ajouté après un match, pas après un surfaçage', () => {
    const { matchs } = placerFile(
      serie(3),
      DEBUT,
      regles({ surfacageTousLesNMatchs: 2, dureeInterMatchMin: 5 }),
    );
    // 09:00–09:27, +5 → 09:32–09:59, +5 → surfaçage 10:04–10:24 → 10:24.
    expect(matchs.map((m) => hh(m.debut))).toEqual(['09:00', '09:32', '10:24']);
  });

  it('durée de surfaçage nulle : aucun surfaçage produit', () => {
    expect(
      placerFile(
        serie(6),
        DEBUT,
        regles({ dureeSurfacageMin: 0, surfacageTousLesNMatchs: 1 }),
      ).surfacages,
    ).toEqual([]);
  });

  it('AVANT_FINALE : forcé avant la finale même si le bloc n’est pas plein', () => {
    const file = [...serie(2), r('v1', 'v2', { estFinale: true })];
    const avec = placerFile(
      file,
      DEBUT,
      regles({ surfacageAvantFinale: true }),
    );
    expect(avec.surfacages.map((s) => [hh(s.debut), s.motif])).toEqual([
      ['09:54', 'AVANT_FINALE'],
    ]);
    expect(hh(avec.matchs[2].debut)).toBe('10:14');
    const sans = placerFile(
      file,
      DEBUT,
      regles({ surfacageAvantFinale: false }),
    );
    expect(sans.surfacages).toEqual([]);
    expect(hh(sans.matchs[2].debut)).toBe('09:54');
  });

  it('AVANT_FINALE sans doublon : bloc plein → un seul surfaçage BLOC, compteur remis à 0', () => {
    const file = [...serie(4), r('v1', 'v2', { estFinale: true })];
    const { surfacages } = placerFile(
      file,
      DEBUT,
      regles({ surfacageAvantFinale: true }),
    );
    expect(surfacages.map((s) => s.motif)).toEqual(['BLOC']);
  });

  it('AVANT_FINALE ignoré si la finale ouvre la journée (compteur nul)', () => {
    const { surfacages } = placerFile(
      [r('v1', 'v2', { estFinale: true })],
      DEBUT,
      regles({ surfacageAvantFinale: true }),
    );
    expect(surfacages).toEqual([]);
  });
});

describe('placerFile — dépendances et délai de clôture (O7)', () => {
  const poule = [
    r('a1', 'a2', { groupeId: 12 }),
    r('a3', 'a4', { groupeId: 12 }),
  ]; // fin 09:54

  it('match alimenté par une poule : fin du dernier match de la poule + délai', () => {
    const file = [...poule, unique('d1', 14, 1, 12, 12)];
    const { matchs } = placerFile(
      file,
      DEBUT,
      regles({ delaiClotureClassementMin: 23, dureeSurfacageMin: 30 }),
    );
    expect(hh(matchs[2].debut)).toBe('10:17');
  });

  it('ATTENTE : surfaçage au début de l’attente (≥ durée), sans retarder le match — cas 2027 11:02', () => {
    const file = [...poule, unique('d1', 14, 1, 12, 12)];
    const { matchs, surfacages } = placerFile(
      file,
      DEBUT,
      regles({ delaiClotureClassementMin: 43 }),
    );
    expect(surfacages.map((s) => [hh(s.debut), hh(s.fin), s.motif])).toEqual([
      ['09:54', '10:14', 'ATTENTE'],
    ]);
    expect(hh(matchs[2].debut)).toBe('10:37'); // 09:54 + 43, pas 10:14 + 43
  });

  it('attente plus courte qu’un surfaçage : pas de surfaçage, la glace reste libre', () => {
    const file = [...poule, unique('d1', 14, 1, 12, 12)];
    const { matchs, surfacages } = placerFile(
      file,
      DEBUT,
      regles({ delaiClotureClassementMin: 10 }),
    );
    expect(surfacages).toEqual([]);
    expect(hh(matchs[2].debut)).toBe('10:04');
  });

  it('source à 2 places (match unique) : aucun délai de clôture', () => {
    const d1 = unique('d1', 14, 1, 12, 12, { phaseOrdre: 2 });
    const finale = unique('f', 21, 2, 14, 14, { phaseOrdre: 3 });
    const { matchs } = placerFile(
      [d1, finale],
      DEBUT,
      regles({ delaiClotureClassementMin: 43 }),
    );
    expect(hh(matchs[1].debut)).toBe('09:33');
  });

  it('source jouée la veille (absente du jour) : aucune contrainte', () => {
    const { matchs } = placerFile(
      [unique('d1', 14, 1, 12, 13)],
      DEBUT,
      regles({ delaiClotureClassementMin: 43 }),
    );
    expect(hh(matchs[0].debut)).toBe('09:00');
  });
});

describe('placerFile — patinoires et équipes (O9, critère 5)', () => {
  it('2 patinoires : matchs en parallèle et surfaçages comptés par patinoire', () => {
    const { matchs, surfacages } = placerFile(
      serie(10),
      DEBUT,
      regles({ nbPatinoires: 2, surfacageTousLesNMatchs: 2 }),
    );
    expect(matchs.slice(0, 4).map((m) => [m.patinoire, hh(m.debut)])).toEqual([
      [1, '09:00'],
      [2, '09:00'],
      [1, '09:27'],
      [2, '09:27'],
    ]);
    const parPatinoire = (p: number) =>
      surfacages.filter((s) => s.patinoire === p).length;
    expect(parPatinoire(1)).toBe(2);
    expect(parPatinoire(2)).toBe(2);
    expect(new Set(matchs.map((m) => m.patinoire))).toEqual(new Set([1, 2]));
  });

  it('une équipe ne joue jamais deux matchs en même temps (2 patinoires)', () => {
    const { matchs } = placerFile(
      [r('a', 'b'), r('a', 'c')],
      DEBUT,
      regles({ nbPatinoires: 2 }),
    );
    expect(hh(matchs[1].debut)).toBe('09:27');
  });

  it('égalité : la patinoire de plus petit numéro', () => {
    const { matchs } = placerFile(serie(1), DEBUT, regles({ nbPatinoires: 3 }));
    expect(matchs[0].patinoire).toBe(1);
  });
});

describe('placerFile — repos (O6)', () => {
  it('équipe réelle : début moins fin de son match précédent du jour', () => {
    const { repos } = placerFile(
      [r('a', 'b'), r('c', 'd'), r('a', 'c')],
      DEBUT,
      regles(),
    );
    // a : 09:54 − 09:27 = 27 ; c : 09:54 − 09:54 = 0.
    expect(repos).toEqual([27, 0]);
  });

  it('placeholder de rang : pire cas = fin du dernier match du groupe source', () => {
    const file = [
      r('a1', 'a2', { groupeId: 12 }),
      r('a3', 'a4', { groupeId: 12 }),
      unique('d1', 14, 1, 12, 12),
    ];
    const { repos } = placerFile(
      file,
      DEBUT,
      regles({ delaiClotureClassementMin: 6 }),
    );
    expect(repos).toEqual([6, 6]);
  });
});

describe('comparerLeximin', () => {
  it('compare le plus petit repos, puis le suivant', () => {
    expect(comparerLeximin([40, 90], [43, 50])).toBeLessThan(0);
    expect(comparerLeximin([43, 90], [43, 50])).toBeGreaterThan(0);
    expect(comparerLeximin([90, 43], [43, 90])).toBe(0);
  });
});

describe('ordonnancerJour (O5)', () => {
  /** 6 équipes, 3 tours (méthode du cercle) : beaucoup d’ordres possibles. */
  function poule6(groupeId: number, ordre: number, p: string) {
    const tours = [
      [
        [1, 6],
        [2, 5],
        [3, 4],
      ],
      [
        [1, 5],
        [6, 4],
        [2, 3],
      ],
      [
        [1, 4],
        [5, 3],
        [6, 2],
      ],
    ];
    return tours.flatMap((paires, tour) =>
      paires.map(([x, y]) =>
        r(`${p}${x}`, `${p}${y}`, { groupeId, groupeOrdre: ordre, tour }),
      ),
    );
  }

  it('choisit un ordre au moins aussi bon que l’ordre canonique, sans casser l’entrelacement', () => {
    const rencontres = [...poule6(12, 1, 'A'), ...poule6(13, 2, 'B')];
    const canonique = placerFile(
      etapesDuJour(rencontres).flat(),
      DEBUT,
      regles(),
    );
    const o = ordonnancerJour(rencontres, DEBUT, regles());
    expect(o.reposMinimalMin).toBeGreaterThanOrEqual(
      Math.min(...canonique.repos),
    );
    expect(
      comparerLeximin(
        placerFile(
          o.matchs.map((m) => rencontres.find((x) => x.cle === m.cle)!),
          DEBUT,
          regles(),
        ).repos,
        canonique.repos,
      ),
    ).toBeGreaterThanOrEqual(0);
    // Alternance A, B conservée et tours respectés (critère 4).
    const groupes = o.matchs.map(
      (m) => rencontres.find((x) => x.cle === m.cle)!,
    );
    expect(groupes.map((g) => g.groupeId)).toEqual(
      Array.from({ length: 18 }, (_, i) => (i % 2 === 0 ? 12 : 13)),
    );
    expect(groupes.map((g) => g.tour)).toEqual([
      0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2,
    ]);
  });

  it('sur une patinoire, aucun chevauchement entre matchs et surfaçages', () => {
    const rencontres = [...poule6(12, 1, 'A'), ...poule6(13, 2, 'B')];
    const o = ordonnancerJour(rencontres, DEBUT, regles());
    const intervalles = [...o.matchs, ...o.surfacages]
      .map((x) => [x.debut.getTime(), x.fin.getTime()])
      .sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < intervalles.length; i++) {
      expect(intervalles[i][0]).toBeGreaterThanOrEqual(intervalles[i - 1][1]);
    }
    expect(o.matchs).toHaveLength(18);
  });

  it('déterministe et chronologique', () => {
    const rencontres = [...poule6(12, 1, 'A'), ...poule6(13, 2, 'B')];
    const a = ordonnancerJour(rencontres, DEBUT, regles());
    const b = ordonnancerJour(structuredClone(rencontres), DEBUT, regles());
    expect(b.matchs.map((m) => m.cle)).toEqual(a.matchs.map((m) => m.cle));
    const debuts = a.matchs.map((m) => m.debut.getTime());
    expect(debuts).toEqual([...debuts].sort((x, y) => x - y));
  });

  it('repos minimal nul si aucun participant ne joue deux fois', () => {
    expect(
      ordonnancerJour(serie(3), DEBUT, regles()).reposMinimalMin,
    ).toBeNull();
    expect(ordonnancerJour([], DEBUT, regles())).toEqual({
      matchs: [],
      surfacages: [],
      reposMinimalMin: null,
    });
  });

  it(`au-delà de ${ORDRES_MAX} ordres : insertion gloutonne, toutes les rencontres placées`, () => {
    // 8 matchs uniques au même niveau : 8! = 40 320 ordres.
    const poule = [r('p1', 'p2', { groupeId: 1 })];
    const uniques = Array.from({ length: 8 }, (_, i) =>
      unique(`u${i}`, 100 + i, i + 1, 1, 1),
    );
    const o = ordonnancerJour([...poule, ...uniques], DEBUT, regles());
    expect(o.matchs).toHaveLength(9);
    expect(new Set(o.matchs.map((m) => m.cle)).size).toBe(9);
    expect(
      ordonnancerJour([...poule, ...uniques], DEBUT, regles()).matchs.map(
        (m) => m.cle,
      ),
    ).toEqual(o.matchs.map((m) => m.cle));
  });

  it('performance : 4 poules de 8 (repli glouton) en moins de 5 s', () => {
    const poules = [1, 2, 3, 4].flatMap((g) => {
      const equipes = Array.from({ length: 8 }, (_, i) => `G${g}-${i}`);
      const out: RencontreAOrdonnancer[] = [];
      // Méthode du cercle, 7 tours.
      const cercle = [...equipes];
      for (let t = 0; t < 7; t++) {
        for (let i = 0; i < 4; i++) {
          out.push(
            r(cercle[i], cercle[7 - i], {
              groupeId: g,
              groupeOrdre: g,
              tour: t,
            }),
          );
        }
        cercle.splice(1, 0, cercle.pop()!);
      }
      return out;
    });
    const t0 = Date.now();
    const o = ordonnancerJour(poules, DEBUT, regles({ nbPatinoires: 2 }));
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(o.matchs).toHaveLength(112);
  });
});
