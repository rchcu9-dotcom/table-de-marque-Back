import {
  FINALES_GARDIENS,
  FINALES_JOUEURS,
  FinalesImpossiblesError,
  composerQuarts,
  construireTableau,
  coursesDependantes,
  definitionFinales,
  estAtelierTraceFinale,
  horaireMitraillette,
  horairesPhases,
  phaseDuLibelle,
  qualifierJ1,
  type CandidatJ1,
  type ResultatCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import { serpentin } from '@/domain/challenge/services/finales-vitesse/serpentin';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — finale vitesse des gardiens (critère 1).

/** n équipes de 2 gardiens : l'id du meilleur est son rang J1 (= son équipe), le second a l'id 100 + équipe. */
const candidats = (n = 12): CandidatJ1[] =>
  Array.from({ length: n }, (_, i) => i + 1).flatMap((e) => [
    { taJoueurId: 100 + e, taEquipeId: e, numero: 30, prenom: 'P', nom: `B${e}`, tempsJ1Ms: 10_050 + e },
    { taJoueurId: e, taEquipeId: e, numero: 1, prenom: 'P', nom: `N${e}`, tempsJ1Ms: 10_000 + e },
  ]);
const tirage = (n = 12) => composerQuarts(qualifierJ1(candidats(n), FINALES_GARDIENS), FINALES_GARDIENS);
const course = (tour: TourFinale, numero: number, ordre: number[]): ResultatCourse => ({
  tour, numero, valideeLe: new Date(0),
  arrivees: ordre.map((taJoueurId, i) => ({ taJoueurId, place: i + 1, abandon: false })),
});
const tableau = (r: ResultatCourse[], n = 12) => construireTableau(tirage(n), r, FINALES_GARDIENS);
/** Demies gagnées par 9, 2, 11 et 4. */
const DEMIES = [course('DF', 1, [9, 1, 8]), course('DF', 2, [2, 7, 10]), course('DF', 3, [11, 3, 6]), course('DF', 4, [4, 5, 12])];

describe('critère 1 : 12 équipes', () => {
  it('12 qualifiés, le meilleur gardien de chaque équipe ; le second n’entre pas, même plus rapide que d’autres', () => {
    expect(qualifierJ1(candidats(), FINALES_GARDIENS).map((q) => [q.taJoueurId, q.rangJ1])).toEqual(
      Array.from({ length: 12 }, (_, i) => [i + 1, i + 1]),
    );
    const c = candidats(4);
    c[0].tempsJ1Ms = 10_001.5; // second gardien de l'équipe 1, meilleur que l'équipe 2
    expect(qualifierJ1(c, FINALES_GARDIENS).map((q) => q.taJoueurId)).toEqual([1, 2, 3, 4]);
  });

  it('4 demies de 3 en serpentin, aucun quart', () => {
    const t = tableau([]);
    expect(t.tours.QF).toEqual({ courses: [], validees: 0, total: 0 });
    expect(t.tours.DF.courses.map((c) => c.partants)).toEqual([[1, 8, 9], [2, 7, 10], [3, 6, 11], [4, 5, 12]]);
    expect(t.tours.F).toMatchObject({ total: 1, courses: [{ statut: 'EN_ATTENTE', partants: [] }] });
    expect(t.prochaineCourse).toEqual({ tour: 'DF', numero: 1 });
  });

  it('finale à 4 remplie automatiquement après la 4e demie, avec les seuls premiers', () => {
    expect(tableau(DEMIES.slice(0, 3)).tours.F.courses[0].statut).toBe('EN_ATTENTE');
    const t = tableau(DEMIES);
    expect(t.tours.DF.courses.map((c) => c.qualifies)).toEqual([[9], [2], [11], [4]]);
    expect(t.tours.F.courses[0]).toMatchObject({ statut: 'A_COURIR', partants: [2, 4, 9, 11] });
    expect(t.prochaineCourse).toEqual({ tour: 'F', numero: 1 });
  });

  it('finale validée : classement 1 à 4 et vainqueur', () => {
    const t = tableau([...DEMIES, course('F', 1, [11, 2, 9, 4])]);
    expect(t.classementFinal!.map((a) => [a.place, a.taJoueurId])).toEqual([[1, 11], [2, 2], [3, 9], [4, 4]]);
    expect(t.vainqueur).toBe(11);
    expect(t.prochaineCourse).toBeNull();
  });

  it('rouvrir une demie remet la finale en attente ; rouvrir la finale n’a pas d’autre effet', () => {
    expect(coursesDependantes('DF', 2, FINALES_GARDIENS)).toEqual([{ tour: 'F', numero: 1 }]);
    expect(coursesDependantes('F', 1, FINALES_GARDIENS)).toEqual([]);
  });
});

describe('moins de 12 gardiens', () => {
  it('4 suffisent (un par demie) ; 3 : impossible, avec le bon minimum', () => {
    expect(tableau([], 4).tours.DF.courses.map((c) => c.partants)).toEqual([[1], [2], [3], [4]]);
    expect(() => tirage(3)).toThrow(FinalesImpossiblesError);
    expect(() => tirage(3)).toThrow('3 qualifié(s), il en faut au moins 4');
  });

  it('9 gardiens : la demie 1 est complète, aucun couloir fantôme', () => {
    expect(tableau([], 9).tours.DF.courses.map((c) => c.partants)).toEqual([[1, 8, 9], [2, 7], [3, 6], [4, 5]]);
  });
});

describe('serpentin et définitions', () => {
  it('serpentin sur 2 courses = demies des joueurs ; liste vide ou incomplète', () => {
    expect(serpentin([1, 2, 3, 4, 5, 6, 7, 8], 2)).toEqual([[1, 4, 5, 8], [2, 3, 6, 7]]);
    expect(serpentin([], 2)).toEqual([[], []]);
    expect(serpentin([1, 2, 3], 1)).toEqual([[1, 2, 3]]);
  });

  it('chaque discipline a son atelier de trace', () => {
    expect(definitionFinales('vitesse_gardiens')).toBe(FINALES_GARDIENS);
    expect(definitionFinales('vitesse_joueurs')).toBe(FINALES_JOUEURS);
    expect(FINALES_GARDIENS.atelierTrace).toBe('vitesse_finale_gardiens');
    expect(['vitesse_finale', 'vitesse_finale_gardiens', 'gardien_mitraillette', 'vitesse'].map(estAtelierTraceFinale)).toEqual([true, true, false, false]);
  });
});

describe('horaires de l’agenda', () => {
  it.each([
    ['Challenge – demies vitesse gardiens', 'DF', null],
    ['CHALLENGE - Finale vitesse Gardien', 'F', null],
    ['Challenge – quarts vitesse gardiens', null, null],
    ['Challenge – demies vitesse', null, 'DF'],
    ['Challenge – finale vitesse', null, 'F'],
    ['Challenge – finale mitraillette gardiens', null, null],
    ['Demies vitesse gardiens', null, null],
  ] as const)('« %s » → gardiens %s, joueurs %s', (label, gardiens, joueurs) => {
    expect(phaseDuLibelle(label, FINALES_GARDIENS)).toBe(gardiens);
    expect(phaseDuLibelle(label)).toBe(joueurs);
  });

  it('début le plus tôt par phase ; la mitraillette a son propre horaire, null sans créneau', () => {
    const le = (h: number) => new Date(Date.UTC(2027, 4, 23, h));
    const agenda = [
      { debut: le(12), activiteLabel: 'Challenge – mitraillette' },
      { debut: le(11), activiteLabel: 'Challenge – Mitraillette gardiens' },
      { debut: le(10), activiteLabel: 'Challenge – demies vitesse gardiens' },
      { debut: le(9), activiteLabel: 'Challenge – demies vitesse gardiens' },
      { debut: le(8), activiteLabel: 'Challenge – demies vitesse' },
    ];
    expect(horairesPhases(agenda, FINALES_GARDIENS)).toEqual({ QF: null, DF: le(9), F: null });
    expect(horaireMitraillette(agenda)).toEqual(le(11));
    expect(horaireMitraillette(agenda.slice(2))).toBeNull();
  });
});
