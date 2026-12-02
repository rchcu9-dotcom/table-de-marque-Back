/**
 * Répartition des tours d'une phase entre ses jours (spec
 * planning-phase-sur-plusieurs-jours, P3 à P5).
 */
import {
  dureeJourneeEstimeeMin,
  estSaisieExplicite,
  JourDePhase,
  repartirTours,
  verifierToursSaisis,
} from './repartition-tours';

const jour = (
  jourId: number,
  numeroJour: number,
  nbTours: number | null,
  capaciteMin = 600,
): JourDePhase => ({ jourId, numeroJour, nbTours, capaciteMin });

const intervalles = (r: ReturnType<typeof repartirTours>, ids: number[]) =>
  ids.map((id) => r.parJour.get(id));

describe('repartirTours — mode explicite (P3)', () => {
  it('Brassage 2027 : J1 = 4, J2 = 1 → [0,4[ puis [4,5[', () => {
    const r = repartirTours(5, [jour(1, 1, 4), jour(2, 2, 1)]);
    expect(r.mode).toBe('EXPLICITE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 4 },
      { debut: 4, fin: 5 },
    ]);
  });

  it('jours pris dans l’ordre numeroJour, quel que soit l’ordre reçu', () => {
    const r = repartirTours(5, [jour(2, 2, 1), jour(1, 1, 4)]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 4 },
      { debut: 4, fin: 5 },
    ]);
  });

  it('jour sans saisie alors qu’un autre en a une : 0 tour (spec §3)', () => {
    const r = repartirTours(5, [jour(1, 1, 5), jour(2, 2, null)]);
    expect(r.mode).toBe('EXPLICITE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 5 },
      { debut: 5, fin: 5 },
    ]);
  });

  it('0 tour saisi le premier jour : tout le deuxième', () => {
    const r = repartirTours(5, [jour(1, 1, 0), jour(2, 2, 5)]);
    expect(r.mode).toBe('EXPLICITE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 0 },
      { debut: 0, fin: 5 },
    ]);
  });

  it('somme trop grande : intervalles tronqués à totalTours (la validation bloque en amont)', () => {
    const r = repartirTours(5, [jour(1, 1, 4), jour(2, 2, 2)]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 4 },
      { debut: 4, fin: 5 },
    ]);
  });

  it('somme trop petite : les tours au-delà n’ont pas de jour', () => {
    const r = repartirTours(5, [jour(1, 1, 2), jour(2, 2, 1)]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 2 },
      { debut: 2, fin: 3 },
    ]);
  });
});

describe('repartirTours — mode automatique (P4)', () => {
  it('critère 4 : 5 tours sur 2 jours de même amplitude → 3 + 2, le premier jour prend le surplus', () => {
    const r = repartirTours(5, [jour(1, 1, null, 600), jour(2, 2, null, 600)]);
    expect(r.mode).toBe('AUTOMATIQUE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 3 },
      { debut: 3, fin: 5 },
    ]);
  });

  it('plus fort reste : le tour unique va au jour dont la part fractionnaire est la plus grande', () => {
    const r = repartirTours(1, [jour(1, 1, null, 500), jour(2, 2, null, 700)]);
    // Quotas 0,417 et 0,583 : le plus fort reste (J2) l’emporte.
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 0 },
      { debut: 0, fin: 1 },
    ]);
  });

  it('restes égaux : le jour le plus long prend le surplus, même s’il est le second', () => {
    const r = repartirTours(5, [jour(1, 1, null, 300), jour(2, 2, null, 700)]);
    // Quotas 1,5 et 3,5 : restes égaux → jour le plus long (J2).
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 1 },
      { debut: 1, fin: 5 },
    ]);
  });

  it('prod 2027 : J1 755 min, J2 540 min → 3 + 2', () => {
    const r = repartirTours(5, [jour(1, 1, null, 755), jour(2, 2, null, 540)]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 3 },
      { debut: 3, fin: 5 },
    ]);
  });

  it('trois jours égaux, 5 tours → 2 + 2 + 1, tours entiers, contigus et dans l’ordre', () => {
    const r = repartirTours(5, [
      jour(1, 1, null),
      jour(2, 2, null),
      jour(3, 3, null),
    ]);
    expect(intervalles(r, [1, 2, 3])).toEqual([
      { debut: 0, fin: 2 },
      { debut: 2, fin: 4 },
      { debut: 4, fin: 5 },
    ]);
  });

  it('un seul jour : tous les tours', () => {
    const r = repartirTours(5, [jour(1, 1, null)]);
    expect(r.parJour.get(1)).toEqual({ debut: 0, fin: 5 });
  });

  it('capacités toutes nulles : parts égales', () => {
    const r = repartirTours(4, [jour(1, 1, null, 0), jour(2, 2, null, 0)]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 2 },
      { debut: 2, fin: 4 },
    ]);
  });

  it('0 tour ou aucun jour : intervalles vides, aucune erreur', () => {
    expect(repartirTours(0, [jour(1, 1, null)]).parJour.get(1)).toEqual({
      debut: 0,
      fin: 0,
    });
    expect(repartirTours(5, []).parJour.size).toBe(0);
  });

  it('la somme couvre exactement totalTours', () => {
    for (const total of [1, 3, 5, 7, 11]) {
      const r = repartirTours(total, [
        jour(1, 1, null, 755),
        jour(2, 2, null, 540),
        jour(3, 3, null, 120),
      ]);
      const somme = [...r.parJour.values()].reduce(
        (s, i) => s + (i.fin - i.debut),
        0,
      );
      expect(somme).toBe(total);
    }
  });
});

describe('estSaisieExplicite', () => {
  it('vrai dès qu’un jour a une saisie, y compris 0', () => {
    expect(estSaisieExplicite([jour(1, 1, null), jour(2, 2, null)])).toBe(
      false,
    );
    expect(estSaisieExplicite([jour(1, 1, 0), jour(2, 2, null)])).toBe(true);
  });
});

describe('verifierToursSaisis (P5)', () => {
  it('sans saisie : ok', () => {
    expect(
      verifierToursSaisis(5, [jour(1, 1, null), jour(2, 2, null)]),
    ).toEqual({ ok: true });
  });

  it('4 + 1 = 5 : ok', () => {
    expect(verifierToursSaisis(5, [jour(1, 1, 4), jour(2, 2, 1)])).toEqual({
      ok: true,
    });
  });

  it('4 + 2 ≠ 5 : ko avec le total saisi', () => {
    expect(verifierToursSaisis(5, [jour(1, 1, 4), jour(2, 2, 2)])).toEqual({
      ok: false,
      totalSaisi: 6,
    });
  });

  it('jour à null compté 0 : 4 + null ≠ 5', () => {
    expect(verifierToursSaisis(5, [jour(1, 1, 4), jour(2, 2, null)])).toEqual({
      ok: false,
      totalSaisi: 4,
    });
  });
});

describe('repartirTours — remplissage par durée estimée (P4 bis)', () => {
  // 2 poules de 6 : 6 matchs de 27 min par tour, surfaçage 20 min tous les 4 matchs.
  const estimee = (debut: number, nb: number) =>
    dureeJourneeEstimeeMin({
      dureesMatchsMin: Array(6 * nb).fill(27),
      nbPatinoires: 1,
      dureeSurfacageMin: 20,
      surfacageTousLesNMatchs: 4,
      dureeInterMatchMin: 0,
      delaiClotureMin: 0,
      surfacageAvantFinale: false,
    });
  const avecEstimation = (j: JourDePhase): JourDePhase => ({
    ...j,
    dureeEstimeeMin: estimee,
  });

  it('prod 2027 : J1 755 min reçoit 4 tours (748 min), le J2 le reste', () => {
    const r = repartirTours(5, [
      avecEstimation(jour(1, 1, null, 755)),
      avecEstimation(jour(2, 2, null, 540)),
    ]);
    expect(r.mode).toBe('AUTOMATIQUE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 4 },
      { debut: 4, fin: 5 },
    ]);
  });

  it('le dernier jour prend tout le reste, même s’il déborde', () => {
    const r = repartirTours(5, [
      avecEstimation(jour(1, 1, null, 100)),
      avecEstimation(jour(2, 2, null, 100)),
    ]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 0 },
      { debut: 0, fin: 5 },
    ]);
  });

  it('un premier jour assez long prend tous les tours', () => {
    const r = repartirTours(5, [
      avecEstimation(jour(1, 1, null, 2000)),
      avecEstimation(jour(2, 2, null, 540)),
    ]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 5 },
      { debut: 5, fin: 5 },
    ]);
  });

  it('sans estimation sur tous les jours : prorata (P4) inchangé', () => {
    const r = repartirTours(5, [
      avecEstimation(jour(1, 1, null, 755)),
      jour(2, 2, null, 540),
    ]);
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 3 },
      { debut: 3, fin: 5 },
    ]);
  });

  it('une saisie explicite reste prioritaire', () => {
    const r = repartirTours(5, [
      avecEstimation(jour(1, 1, 2, 755)),
      avecEstimation(jour(2, 2, 3, 540)),
    ]);
    expect(r.mode).toBe('EXPLICITE');
    expect(intervalles(r, [1, 2])).toEqual([
      { debut: 0, fin: 2 },
      { debut: 2, fin: 5 },
    ]);
  });
});

describe('dureeJourneeEstimeeMin', () => {
  const base = {
    nbPatinoires: 1,
    dureeSurfacageMin: 20,
    surfacageTousLesNMatchs: 4,
    dureeInterMatchMin: 0,
    delaiClotureMin: 0,
    surfacageAvantFinale: false,
  };

  it('aucun match : 0', () => {
    expect(dureeJourneeEstimeeMin({ ...base, dureesMatchsMin: [] })).toBe(0);
  });

  it('24 matchs de 27 min, surfaçage tous les 4 : 648 + 5 × 20 = 748', () => {
    expect(
      dureeJourneeEstimeeMin({ ...base, dureesMatchsMin: Array(24).fill(27) }),
    ).toBe(748);
  });

  it('inter-match, délai de clôture et surfaçage avant finale', () => {
    expect(
      dureeJourneeEstimeeMin({
        ...base,
        dureesMatchsMin: [27, 27, 33],
        dureeInterMatchMin: 5,
        delaiClotureMin: 43,
        surfacageAvantFinale: true,
      }),
    ).toBe(87 + 2 * 5 + 20 + 43);
  });

  it('2 patinoires : matchs répartis, surfaçages comptés par patinoire', () => {
    // 8 matchs → 4 par patinoire : 8 × 27 / 2 = 108, aucun bloc de 4 dépassé.
    expect(
      dureeJourneeEstimeeMin({
        ...base,
        nbPatinoires: 2,
        dureesMatchsMin: Array(8).fill(27),
      }),
    ).toBe(108);
  });
});
