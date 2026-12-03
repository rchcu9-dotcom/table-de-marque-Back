/**
 * Test « golden » de l'ordonnancement (spec planning-ordonnancement-patinoire-
 * et-surfacage, critères 1 à 4 et 7) : l'entrée est lue directement dans
 * data/exports/agenda-sportif-2027.csv (équipes, groupes, tours de 6 matchs),
 * ce qui découple ce test des features 1 et 3.
 *
 * Paramètres 2027 : 1 patinoire, poule 27 min, finale 33 min, surfaçage 20 min,
 * N = 4, surfaçage avant finale, délai de clôture 43 min (decisions.json).
 * Les heures du CSV sont traitées comme des instants UTC : seul l'écart compte.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  comparerLeximin,
  etapesDuJour,
  ordonnancerJour,
  placerFile,
  RencontreAOrdonnancer,
} from './ordonnancement-patinoire';

const CSV = path.resolve(
  __dirname,
  '../../../../test/fixtures/agenda-sportif-2027.csv',
);
const lignes = fs
  .readFileSync(CSV, 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(';'));

/** Graphe 2027 de prod (format_groupes) : groupeId, ordre, phase. */
const GROUPES: Record<string, { id: number; ordre: number; phase: number }> = {
  'Poule A': { id: 12, ordre: 1, phase: 1 },
  'Poule B': { id: 13, ordre: 2, phase: 1 },
  'Demi-finale 1': { id: 14, ordre: 1, phase: 2 },
  'Demi-finale 2': { id: 15, ordre: 2, phase: 2 },
  'Match 5e place': { id: 16, ordre: 3, phase: 2 },
  'Match 7e place': { id: 17, ordre: 4, phase: 2 },
  'Match 9e place': { id: 18, ordre: 5, phase: 2 },
  'Match 11e place': { id: 19, ordre: 6, phase: 2 },
  'Petite finale': { id: 20, ordre: 1, phase: 3 },
  Finale: { id: 21, ordre: 2, phase: 3 },
};
const SOURCE = (libelle: string): number | null =>
  /Poule A$/.test(libelle)
    ? 12
    : /Poule B$/.test(libelle)
      ? 13
      : /Demi-finale 1$/.test(libelle)
        ? 14
        : /Demi-finale 2$/.test(libelle)
          ? 15
          : null;

const REGLES_2027 = {
  nbPatinoires: 1,
  dureeSurfacageMin: 20,
  surfacageTousLesNMatchs: 4,
  surfacageAvantFinale: true,
  delaiClotureClassementMin: 43,
  dureeInterMatchMin: 0,
};

const DEBUT = {
  J1: '2027-05-29T09:00:00.000Z',
  J2: '2027-05-30T08:00:00.000Z',
} as const;
const hh = (d: Date) => d.toISOString().slice(11, 16);

/** Rencontres d'un jour, dans l'ordre du CSV ; les tours de poule = blocs de 3 matchs par poule. */
function rencontresDu(
  jour: 'J1' | 'J2',
  premierTour: number,
): RencontreAOrdonnancer[] {
  const parGroupe: Record<number, number> = {};
  return lignes
    .filter((l) => l[0] === jour && l[4] !== '')
    .map((l) => {
      const g = GROUPES[l[6]];
      const estPoule = g.phase === 1;
      const rang = (parGroupe[g.id] = (parGroupe[g.id] ?? -1) + 1);
      return {
        cle: `n${l[4]}`,
        phaseOrdre: g.phase,
        groupeId: g.id,
        groupeOrdre: g.ordre,
        estPoule,
        tour: estPoule ? premierTour + Math.floor(rang / 3) : 0,
        participants: [
          { ref: l[7], groupeSourceId: estPoule ? null : SOURCE(l[7]) },
          { ref: l[8], groupeSourceId: estPoule ? null : SOURCE(l[8]) },
        ] as RencontreAOrdonnancer['participants'],
        dureeMin: estPoule ? 27 : 33,
        estFinale: g.id === 21,
      };
    });
}

function ordonnancer(jour: 'J1' | 'J2') {
  const rencontres = rencontresDu(jour, jour === 'J1' ? 0 : 4);
  const o = ordonnancerJour(rencontres, new Date(DEBUT[jour]), REGLES_2027);
  const parCle = new Map(rencontres.map((r) => [r.cle, r]));
  const sequence = [
    ...o.matchs.map((m) => ({
      debut: m.debut,
      fin: m.fin,
      rencontre: parCle.get(m.cle)!,
      motif: null as string | null,
    })),
    ...o.surfacages.map((s) => ({
      debut: s.debut,
      fin: s.fin,
      rencontre: null,
      motif: s.motif as string,
    })),
  ].sort((a, b) => a.debut.getTime() - b.debut.getTime());
  return { o, rencontres, sequence };
}

/** Lignes attendues du CSV (sans la ligne informative « Pause »). */
const attendu = (jour: 'J1' | 'J2') =>
  lignes.filter((l) => l[0] === jour && !/^Pause/.test(l[5]));

describe('Golden 2027 — ordonnancement sur la patinoire', () => {
  describe.each(['J1', 'J2'] as const)('%s', (jour) => {
    it('critère 7 : début et fin de chaque ligne (matchs et surfaçages) identiques au CSV', () => {
      const { sequence } = ordonnancer(jour);
      expect(sequence.map((x) => `${hh(x.debut)}-${hh(x.fin)}`)).toEqual(
        attendu(jour).map((l) => `${l[2]}-${l[3]}`),
      );
      expect(sequence.map((x) => (x.motif ? 'Surfaçage' : 'match'))).toEqual(
        attendu(jour).map((l) =>
          l[5] === 'Surfaçage' ? 'Surfaçage' : 'match',
        ),
      );
    });

    it('critère 4 : même groupe que le CSV à chaque position de poule (alternance A, B)', () => {
      const { sequence } = ordonnancer(jour);
      const groupesObtenus = sequence
        .filter((x) => x.rencontre?.estPoule)
        .map((x) => x.rencontre!.groupeId);
      const groupesAttendus = attendu(jour)
        .filter((l) => l[5] === 'Brassage')
        .map((l) => GROUPES[l[6]].id);
      expect(groupesObtenus).toEqual(groupesAttendus);
    });

    it('critère 7 : même ensemble de rencontres dans chaque étape (seul l’ordre interne peut différer)', () => {
      const { rencontres, o } = ordonnancer(jour);
      const position = new Map(o.matchs.map((m, i) => [m.cle, i]));
      const etapes = etapesDuJour(rencontres);
      let curseur = 0;
      for (const etape of etapes) {
        const positions = etape
          .map((r) => position.get(r.cle)!)
          .sort((a, b) => a - b);
        expect(positions).toEqual(etape.map((_, i) => curseur + i));
        curseur += etape.length;
      }
    });
  });

  it('critère 1 : J1, 24 matchs de 9:00 à 21:28, 5 surfaçages, repos minimal ≥ 101 min (référence)', () => {
    const { o } = ordonnancer('J1');
    expect(o.matchs).toHaveLength(24);
    expect(hh(o.matchs[0].debut)).toBe('09:00');
    expect(hh(o.matchs[23].fin)).toBe('21:28');
    expect(o.surfacages).toHaveLength(5);
    expect(o.surfacages.every((s) => s.motif === 'BLOC')).toBe(true);
    expect(o.reposMinimalMin).toBeGreaterThanOrEqual(101);
    // Fenêtre J1 9:00–21:35 : aucun match hors horaires.
    expect(o.matchs.every((m) => hh(m.fin) <= '21:35')).toBe(true);
  });

  it('critère 2 : J2, poules, classement et demies, petite finale, surfaçage, finale ; fin ≤ 17:00', () => {
    const { o, sequence } = ordonnancer('J2');
    expect(o.surfacages.map((s) => [hh(s.debut), s.motif])).toEqual([
      ['09:48', 'BLOC'],
      ['11:02', 'ATTENTE'],
      ['13:57', 'BLOC'],
      ['15:56', 'AVANT_FINALE'],
    ]);
    const phases = sequence
      .filter((x) => x.rencontre)
      .map((x) => x.rencontre!.phaseOrdre);
    expect(phases).toEqual([1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3]);
    const derniers = sequence.slice(-3);
    expect(derniers[0].rencontre!.groupeId).toBe(20); // petite finale
    expect(derniers[1].motif).toBe('AVANT_FINALE');
    expect(derniers[2].rencontre!.groupeId).toBe(21); // finale
    expect(hh(derniers[2].fin) <= '17:00').toBe(true);
  });

  it('critère 3 : aucune demie ni aucun match de classement avant la fin des poules + délai (11:45)', () => {
    const { sequence } = ordonnancer('J2');
    const finPoules = Math.max(
      ...sequence
        .filter((x) => x.rencontre?.estPoule)
        .map((x) => x.fin.getTime()),
    );
    const phase2 = sequence.filter((x) => x.rencontre?.phaseOrdre === 2);
    expect(phase2).toHaveLength(6);
    for (const x of phase2) {
      expect(x.debut.getTime()).toBeGreaterThanOrEqual(finPoules + 43 * 60_000);
    }
    expect(hh(phase2[0].debut)).toBe('11:45');
  });

  it.each(['J1', 'J2'] as const)(
    'critère 7 (%s) : repos minimal et leximin au moins aussi bons que l’ordre exact du CSV',
    (jour) => {
      const { o, rencontres } = ordonnancer(jour);
      // Ordre exact du CSV, rejoué sur les mêmes règles (repos pire cas des placeholders).
      const csv = placerFile(
        rencontresDu(jour, jour === 'J1' ? 0 : 4),
        new Date(DEBUT[jour]),
        REGLES_2027,
      );
      const parCle = new Map(rencontres.map((r) => [r.cle, r]));
      const obtenu = placerFile(
        o.matchs.map((m) => parCle.get(m.cle)!),
        new Date(DEBUT[jour]),
        REGLES_2027,
      );
      expect(o.reposMinimalMin).toBe(Math.min(...obtenu.repos));
      expect(o.reposMinimalMin!).toBeGreaterThanOrEqual(Math.min(...csv.repos));
      expect(comparerLeximin(obtenu.repos, csv.repos)).toBeGreaterThanOrEqual(
        0,
      );
    },
  );

  it('J2 : repos minimal de 43 min (pire cas des rangs de poule, comme le CSV)', () => {
    expect(ordonnancer('J2').o.reposMinimalMin).toBe(43);
  });
});
