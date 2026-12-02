/**
 * Génération d'une phase de poule répartie sur plusieurs jours (spec
 * planning-phase-sur-plusieurs-jours, critères 1, 2, 4 et 5 ; P7 et P8), sur le
 * graphe 2027 complet de prod et les affectations du critère 1 de la feature 3.
 * Les rencontres de chaque tour sont comparées à data/exports/agenda-sportif-2027.csv.
 */
import * as fs from 'fs';
import * as path from 'path';
import { GenerationMatchsGrapheService } from './generation-matchs-graphe.service';
import { NumeroMatchAllocator } from './numero-match-allocator';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import {
  equipesEtAffectation2027Complet,
  EQUIPES_REF_2027,
  JOURS_2027,
  makeGraphe2027Complet,
} from './__fixtures__/planning.fixtures';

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

const POULES = { 'Poule A': 12, 'Poule B': 13 } as const;
const [J1, J2] = JOURS_2027;

function generer(
  graphe: FormatGraphe,
  jours: InscEditionJour[] = JOURS_2027,
  surfacageTousLesNMatchs = 4,
) {
  const { equipes, affectationParPlace } = equipesEtAffectation2027Complet();
  const parId = new Map(jours.map((j) => [j.id, j]));
  const joursParPhase = new Map(
    graphe.phases.map((p) => [
      p.id,
      p.joursIds.map((id) => parId.get(id)!).filter(Boolean),
    ]),
  );
  return new GenerationMatchsGrapheService().genere({
    graphe,
    equipes,
    joursParPhase,
    dureeMatchPouleMin: 27,
    dureeMatchFinalMin: 33,
    dureeSurfacageMin: 20,
    dureeInterMatchMin: 0,
    nbPatinoires: 1,
    allocator: new NumeroMatchAllocator(0, 100),
    affectationParPlace,
    surfacageTousLesNMatchs,
    surfacageAvantFinale: true,
    delaiClotureClassementMin: 43,
  });
}

const dePoule = (m: MatchGenere) => m.groupeId === 12 || m.groupeId === 13;
const rencontre = (m: MatchGenere) => `${m.equipe1Nom}-${m.equipe2Nom}`;
const chronologique = (a: MatchGenere, b: MatchGenere) =>
  a.jour - b.jour || a.dateHeure.getTime() - b.dateHeure.getTime();

/** Tours d'une poule (rencontres triées dans chaque tour) : chronologie découpée par 3. */
function tours(rencontres: string[]): string[][] {
  const t: string[][] = [];
  for (let i = 0; i < rencontres.length; i += 3)
    t.push(rencontres.slice(i, i + 3).sort());
  return t;
}

function toursObtenus(matches: MatchGenere[], groupeId: number) {
  return tours(
    matches
      .filter((m) => m.groupeId === groupeId)
      .sort(chronologique)
      .map(rencontre),
  );
}

function toursCsv(poule: keyof typeof POULES) {
  return tours(
    lignesCsv
      .filter((c) => c[5] === 'Brassage' && c[6] === poule)
      .map((c) => `${c[7]}-${c[8]}`),
  );
}

describe('Génération — phase de poule sur plusieurs jours (graphe 2027 complet)', () => {
  describe('critère 1 : Brassage 2×6 sur J1 + J2, J1 = 4 tours, J2 = 1 tour', () => {
    const { matches } = generer(makeGraphe2027Complet());
    const poule = matches.filter(dePoule);

    it('30 matchs de poule, 24 le J1 et 6 le J2 (aucune duplication)', () => {
      expect(poule).toHaveLength(30);
      expect(poule.filter((m) => m.jour === 1)).toHaveLength(24);
      expect(poule.filter((m) => m.jour === 2)).toHaveLength(6);
      const distinctes = new Set(
        poule.map((m) => [m.equipe1Ref, m.equipe2Ref].sort().join('|')),
      );
      expect(distinctes.size).toBe(30);
    });

    it('chaque équipe joue 4 fois le J1 et 1 fois le J2', () => {
      for (const { nom } of EQUIPES_REF_2027) {
        const joue = (jour: number) =>
          poule.filter(
            (m) =>
              m.jour === jour && (m.equipe1Nom === nom || m.equipe2Nom === nom),
          ).length;
        expect({ nom, j1: joue(1), j2: joue(2) }).toEqual({
          nom,
          j1: 4,
          j2: 1,
        });
      }
    });

    it.each(Object.entries(POULES))(
      '%s : rencontres de chaque tour identiques au CSV 2027, orientation comprise',
      (poule, groupeId) => {
        expect(toursObtenus(matches, groupeId)).toEqual(
          toursCsv(poule as keyof typeof POULES),
        );
      },
    );

    it('le tour du J2 est le dernier tour du cercle (tour 4 du CSV)', () => {
      for (const [poule, groupeId] of Object.entries(POULES)) {
        const j2 = matches
          .filter((m) => m.groupeId === groupeId && m.jour === 2)
          .map(rencontre)
          .sort();
        expect(j2).toEqual(toursCsv(poule as keyof typeof POULES)[4]);
      }
    });

    it('les 8 matchs de phase finale sont présents une seule fois, le J2, après la poule', () => {
      const finales = matches.filter((m) => !dePoule(m));
      expect(finales).toHaveLength(8);
      expect(new Set(finales.map((m) => m.groupeId))).toEqual(
        new Set([14, 15, 16, 17, 18, 19, 20, 21]),
      );
      expect(finales.every((m) => m.jour === 2)).toBe(true);
      const derniereDePoule = Math.max(
        ...poule.filter((m) => m.jour === 2).map((m) => m.dateHeure.getTime()),
      );
      expect(
        finales.every((m) => m.dateHeure.getTime() > derniereDePoule),
      ).toBe(true);
    });

    it('déterministe : même graphe et mêmes équipes → mêmes matchs', () => {
      const bis = generer(makeGraphe2027Complet()).matches;
      expect(
        bis.map((m) => [m.jour, m.dateHeure.toISOString(), rencontre(m)]),
      ).toEqual(
        matches.map((m) => [m.jour, m.dateHeure.toISOString(), rencontre(m)]),
      );
    });
  });

  it('critère 2 : Brassage sur un seul jour (J1) → 30 matchs, tous le J1', () => {
    const { matches } = generer(
      makeGraphe2027Complet([{ editionJourId: 1, nbTours: null }]),
    );
    const poule = matches.filter(dePoule);
    expect(poule).toHaveLength(30);
    expect(poule.every((m) => m.jour === 1)).toBe(true);
    expect(matches.filter((m) => !dePoule(m))).toHaveLength(8);
  });

  it('P4 bis — sans saisie, 2 jours de même amplitude : le J1 est rempli (4 tours tiennent en 755 min), le reste au J2', () => {
    const memeAmplitude = new InscEditionJour(
      2,
      2,
      2,
      J2.date,
      J2.heureDebut,
      new Date(
        J2.heureDebut.getTime() +
          (J1.heureFin.getTime() - J1.heureDebut.getTime()),
      ),
      '5V5',
    );
    const { matches } = generer(
      makeGraphe2027Complet([
        { editionJourId: 1, nbTours: null },
        { editionJourId: 2, nbTours: null },
      ]),
      [J1, memeAmplitude],
    );
    const poule = matches.filter(dePoule);
    expect(poule).toHaveLength(30);
    expect(poule.filter((m) => m.jour === 1)).toHaveLength(24);
    expect(poule.filter((m) => m.jour === 2)).toHaveLength(6);
  });

  it('P4 bis — prod 2027 sans saisie (755 min / 540 min, surfaçage tous les 4) : 4 + 1 tours, comme la saisie manuelle', () => {
    const auto = generer(
      makeGraphe2027Complet([
        { editionJourId: 1, nbTours: null },
        { editionJourId: 2, nbTours: null },
      ]),
    ).matches;
    const poule = auto.filter(dePoule);
    expect(poule.filter((m) => m.jour === 1)).toHaveLength(24);
    expect(poule.filter((m) => m.jour === 2)).toHaveLength(6);
    // Même planning que la saisie explicite 4 + 1 (critère 1).
    const explicite = generer(makeGraphe2027Complet()).matches;
    expect(
      auto.map((m) => [m.jour, m.dateHeure.toISOString(), rencontre(m)]),
    ).toEqual(
      explicite.map((m) => [m.jour, m.dateHeure.toISOString(), rencontre(m)]),
    );
    // Le J1 ne déborde pas de son horaire (fin 21:35).
    const finJ1 = Math.max(
      ...auto
        .filter((m) => m.jour === 1)
        .map((m) => m.dateHeure.getTime() + m.dureeMin * 60_000),
    );
    expect(finJ1).toBeLessThanOrEqual(J1.heureFin.getTime());
  });

  it('P4 bis — surfaçage après chaque match : seuls 2 tours (12 matchs) tiennent le J1, les 3 autres vont au J2', () => {
    const { matches } = generer(
      makeGraphe2027Complet([
        { editionJourId: 1, nbTours: null },
        { editionJourId: 2, nbTours: null },
      ]),
      JOURS_2027,
      1,
    );
    const poule = matches.filter(dePoule);
    expect(poule.filter((m) => m.jour === 1)).toHaveLength(12);
    expect(poule.filter((m) => m.jour === 2)).toHaveLength(18);
  });

  it('saisie explicite avec un jour à 0 tour : tout sur l’autre jour', () => {
    const { matches } = generer(
      makeGraphe2027Complet([
        { editionJourId: 1, nbTours: 5 },
        { editionJourId: 2, nbTours: 0 },
      ]),
    );
    const poule = matches.filter(dePoule);
    expect(poule).toHaveLength(30);
    expect(poule.every((m) => m.jour === 1)).toBe(true);
  });

  it('P7 : groupes à match unique rattachés à J1 + J2 → un seul match chacun, le dernier jour', () => {
    const { matches } = generer(
      makeGraphe2027Complet(undefined, [
        { editionJourId: 1, nbTours: null },
        { editionJourId: 2, nbTours: null },
      ]),
    );
    const phase6 = matches.filter(
      (m) => m.groupeId != null && m.groupeId >= 14 && m.groupeId <= 19,
    );
    expect(phase6).toHaveLength(6);
    expect(phase6.every((m) => m.jour === 2)).toBe(true);
  });

  it('jours 3V3 : le jour 3V3 ne reçoit que ses tours, sans duplication', () => {
    const j2En3v3 = new InscEditionJour(
      2,
      2,
      2,
      J2.date,
      J2.heureDebut,
      J2.heureFin,
      '3V3',
    );
    const { matches } = generer(makeGraphe2027Complet(), [J1, j2En3v3]);
    const poule = matches.filter(dePoule);
    expect(poule).toHaveLength(30);
    expect(poule.filter((m) => m.jour === 1 && !m.is3v3)).toHaveLength(24);
    const j2 = poule.filter((m) => m.jour === 2);
    expect(j2).toHaveLength(6);
    expect(j2.every((m) => m.is3v3)).toBe(true);
  });
});
