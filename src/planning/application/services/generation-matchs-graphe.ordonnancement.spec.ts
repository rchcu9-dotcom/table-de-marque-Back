/**
 * GenerationMatchsGrapheService × ordonnancement sur la patinoire (spec
 * planning-ordonnancement-patinoire-et-surfacage, O2 et critères 4 à 6).
 */
import { GenerationMatchsGrapheService, GenerationMatchsGrapheInput } from './generation-matchs-graphe.service';
import { NumeroMatchAllocator } from './numero-match-allocator';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { FormatGroupe } from '../../domain/entities/format/format-groupe.entity';
import { FormatPhase } from '../../domain/entities/format/format-phase.entity';
import { FormatPlace } from '../../domain/entities/format/format-place.entity';
import { FormatLien } from '../../domain/entities/format/format-lien.entity';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { MatchGenere } from '../../domain/entities/match-genere.entity';

const MIN = 60_000;
const hh = (d: Date) => d.toISOString().slice(11, 16);

function jour(numeroJour: number, typeJournee = '5V5', debut = '09:00', fin = '21:00'): InscEditionJour {
  const date = `2027-05-${28 + numeroJour}`;
  return new InscEditionJour(
    numeroJour,
    2,
    numeroJour,
    new Date(`${date}T00:00:00.000Z`),
    new Date(`${date}T${debut}:00.000Z`),
    new Date(`${date}T${fin}:00.000Z`),
    typeJournee,
  );
}

/**
 * Phase 1 : poules A (10) et B (11) de 4 équipes ; phase 2 : petite finale (20,
 * 2es de poule) puis finale (21, 1ers de poule), la finale étant le dernier
 * groupe de la dernière phase.
 */
function graphe2Poules(): FormatGraphe {
  const places = (g: number) =>
    [1, 2, 3, 4].map((p) => new FormatPlace(g * 10 + p, g, p, 'ALIAS', `P${p}`, null));
  const liee = (id: number, g: number, pos: number, lien: number) => new FormatPlace(id, g, pos, 'LIEE', null, lien);
  return new FormatGraphe(
    2,
    [new FormatPhase(1, 2, 'Poules', 1, [1]), new FormatPhase(2, 2, 'Finales', 2, [1])],
    [
      new FormatGroupe(10, 1, 'Poule A', 1, places(10)),
      new FormatGroupe(11, 1, 'Poule B', 2, places(11)),
      new FormatGroupe(20, 2, 'Petite finale', 1, [liee(201, 20, 1, 1002), liee(202, 20, 2, 1102)]),
      new FormatGroupe(21, 2, 'Finale', 2, [liee(211, 21, 1, 1001), liee(212, 21, 2, 1101)]),
    ],
    [
      new FormatLien(1001, 10, 1, 'LIE', 21, 211),
      new FormatLien(1101, 11, 1, 'LIE', 21, 212),
      new FormatLien(1002, 10, 2, 'LIE', 20, 201),
      new FormatLien(1102, 11, 2, 'LIE', 20, 202),
    ],
    false,
    null,
  );
}

const equipes = Array.from({ length: 8 }, (_, i) => new EquipeSimulation(`real:${i + 1}`, `Équipe ${i + 1}`, false, i + 1));

function generer(over: Partial<GenerationMatchsGrapheInput> = {}, j = jour(1)) {
  return new GenerationMatchsGrapheService().genere({
    graphe: graphe2Poules(),
    equipes,
    joursParPhase: new Map([
      [1, [j]],
      [2, [j]],
    ]),
    dureeMatchPouleMin: 27,
    dureeMatchFinalMin: 33,
    dureeSurfacageMin: 20,
    dureeInterMatchMin: 0,
    nbPatinoires: 1,
    allocator: new NumeroMatchAllocator(0, 100),
    ...over,
  });
}

const fin = (m: MatchGenere) => m.dateHeure.getTime() + m.dureeMin * MIN;

describe('GenerationMatchsGrapheService — ordonnancement sur la patinoire', () => {
  it('critère 4 : une seule patinoire, aucun chevauchement entre matchs ni avec les surfaçages', () => {
    const { matches, surfacages } = generer({ surfacageTousLesNMatchs: 4 });
    const intervalles = [
      ...matches.map((m) => [m.dateHeure.getTime(), fin(m)]),
      ...surfacages!.map((s) => [s.debut.getTime(), s.debut.getTime() + s.dureeMin * MIN]),
    ].sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < intervalles.length; i++) {
      expect(intervalles[i][0]).toBeGreaterThanOrEqual(intervalles[i - 1][1]);
    }
    expect(matches.every((m) => m.patinoire === 1)).toBe(true);
    // Les poules ne repartent plus de l'ouverture du jour : un seul match à 9:00.
    expect(matches.filter((m) => hh(m.dateHeure) === '09:00')).toHaveLength(1);
  });

  it('entrelacement des poules : A, B, A, B… dans chaque tour', () => {
    const { matches } = generer({ surfacageTousLesNMatchs: 4 });
    const poules = matches.filter((m) => m.poule != null).map((m) => m.poule);
    expect(poules.slice(0, 4)).toEqual(['A', 'B', 'A', 'B']);
  });

  it('critère 6 : sans les nouveaux paramètres, même nombre de matchs et un surfaçage après chaque match', () => {
    const { matches, surfacages } = generer();
    expect(matches).toHaveLength(6 + 6 + 2);
    expect(surfacages).toHaveLength(matches.length - 1);
    expect(surfacages!.every((s) => s.motif === 'BLOC')).toBe(true);
  });

  it('numérotation chronologique : matchs et surfaçages mêlés dans la séquence 5v5, matchCase par jour', () => {
    const { matches, surfacages } = generer({ surfacageTousLesNMatchs: 4 });
    const lignes = [
      ...matches.map((m) => ({ n: m.numMatch, t: m.dateHeure.getTime() })),
      ...surfacages!.map((s) => ({ n: s.numMatch, t: s.debut.getTime() })),
    ].sort((a, b) => a.n - b.n);
    expect(lignes.map((l) => l.n)).toEqual(lignes.map((_, i) => i + 1));
    expect(lignes.map((l) => l.t)).toEqual([...lignes.map((l) => l.t)].sort((a, b) => a - b));
    expect(surfacages![0].numMatch).toBe(5); // après le 4e match, comme en 2026
    expect(matches.map((m) => m.matchCase)).toEqual(matches.map((_, i) => i + 1));
  });

  it('critère 3 : petite finale et finale après la fin des poules + délai de clôture ; métadonnées conservées', () => {
    const { matches } = generer({ surfacageTousLesNMatchs: 4, delaiClotureClassementMin: 43 });
    const finPoules = Math.max(...matches.filter((m) => m.poule != null).map(fin));
    const petite = matches.find((m) => m.groupeId === 20)!;
    const finale = matches.find((m) => m.groupeId === 21)!;
    expect(petite.dateHeure.getTime()).toBe(finPoules + 43 * MIN);
    expect(finale.dateHeure.getTime()).toBeGreaterThan(petite.dateHeure.getTime());
    expect(finale).toMatchObject({
      equipe1Ref: 'placeholder:groupe-10-rang-1',
      equipe2Ref: 'placeholder:groupe-11-rang-1',
      refVainqueurProduit: 'placeholder:groupe-21-rang-1',
      refPerdantProduit: 'placeholder:groupe-21-rang-2',
      dureeMin: 33,
      phase: 'FINALE',
      is3v3: false,
      patinoire: 1,
    });
    expect(matches[matches.length - 1]).toBe(finale);
  });

  it('surfaçage avant la finale (dernier groupe de la dernière phase)', () => {
    const { matches, surfacages } = generer({ surfacageTousLesNMatchs: 4, surfacageAvantFinale: true });
    const finale = matches.find((m) => m.groupeId === 21)!;
    const avant = surfacages!.find((s) => s.motif === 'AVANT_FINALE')!;
    expect(avant).toBeDefined();
    expect(avant.debut.getTime() + avant.dureeMin * MIN).toBe(finale.dateHeure.getTime());
  });

  it('critère 5 : 2 patinoires, matchs répartis sur les deux files, surfaçages comptés par patinoire', () => {
    const { matches, surfacages } = generer({ nbPatinoires: 2, surfacageTousLesNMatchs: 2 });
    expect(new Set(matches.map((m) => m.patinoire))).toEqual(new Set([1, 2]));
    for (const p of [1, 2]) {
      const n = matches.filter((m) => m.patinoire === p).length;
      const s = surfacages!.filter((x) => x.patinoire === p).length;
      expect(s).toBe(Math.ceil(n / 2) - 1);
    }
    // Une équipe ne joue jamais deux matchs en même temps.
    for (const a of matches) {
      for (const b of matches) {
        if (a === b) continue;
        const commune = [a.equipe1Ref, a.equipe2Ref].some((r) => r === b.equipe1Ref || r === b.equipe2Ref);
        if (commune) expect(fin(a) <= b.dateHeure.getTime() || fin(b) <= a.dateHeure.getTime()).toBe(true);
      }
    }
  });

  it('jour 3V3 : ancien placement conservé (numéros > 100, sans patinoire ni surfaçage)', () => {
    const { matches, surfacages } = generer({ surfacageTousLesNMatchs: 4 }, jour(2, '3V3'));
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.is3v3 && m.numMatch > 100 && m.patinoire === null)).toBe(true);
    expect(surfacages).toEqual([]);
  });
});
