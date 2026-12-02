import {
  VerificationInput,
  VerificationPlanningService,
} from './verification-planning.service';
import { makeEquipe } from './__fixtures__/planning.fixtures';
import {
  CHALLENGE,
  MESSAGES_EXEMPLE,
  REPAS,
  act,
  exempleSpec,
  m,
  paris,
} from './__fixtures__/violations-exemple.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';

/**
 * Spec planning-violations-2 — critères 1 à 3, M7, M8.
 * Fixture des 4 violations réelles : `__fixtures__/violations-exemple.fixtures.ts`.
 */
describe('VerificationPlanningService — messages lisibles (violations 2/5)', () => {
  const service = new VerificationPlanningService();

  describe("critère 1 — les 4 violations de l'exemple", () => {
    it('produisent exactement les messages au format du §3, triés chronologiquement', () => {
      expect(service.verifier(exempleSpec())).toEqual(MESSAGES_EXEMPLE);
    });

    it("le résultat ne dépend pas de l'ordre des données d'entrée", () => {
      const input = exempleSpec();
      expect(
        service.verifier({
          ...input,
          matches: [...input.matches].reverse(),
          activites: [...input.activites].reverse(),
          equipes: [...input.equipes].reverse(),
        }),
      ).toEqual(MESSAGES_EXEMPLE);
    });
  });

  describe('critère 2 — aucun identifiant technique', () => {
    it("ni ref d'équipe, ni id d'activité brut, ni ancienne notation", () => {
      for (const message of service.verifier(exempleSpec())) {
        expect(message).not.toMatch(/\b(ref|real|libre|fictive|placeholder):/);
        expect(message).not.toMatch(/→|déficit|chevauchement|\bmatch\/|\/\d/);
        expect(message).not.toMatch(/ [12] \(/); // un id d'activité à la place du libellé
      }
    });

    it('placeholder de phase finale : nommé par le libellé porté par le match', () => {
      const violations = service.verifier({
        ...exempleSpec(),
        matches: [
          m(30, 'placeholder:groupe-12-rang-1', 'ref:31', paris('16:00'), 27, {
            equipe1Nom: '1er Poule A',
          }),
        ],
        activites: [
          act(
            9,
            'placeholder:groupe-12-rang-1',
            REPAS,
            'Repas',
            paris('15:30'),
            paris('15:50'),
          ),
        ],
      });
      expect(violations).toEqual([
        "1er Poule A — J1 : Repas (15:30–15:50) puis match n°30 contre Cergy (16:00) : 10 min d'écart, 45 min exigées (il manque 35 min)",
      ]);
    });

    it('replis documentés : ref brute sans aucun nom, « Activité n°<id> » sans libellé', () => {
      const violations = service.verifier({
        ...exempleSpec(),
        equipes: [],
        matches: [],
        activites: [
          {
            ...act(1, 'libre:7', 7, '', paris('15:00'), paris('15:30')),
            equipeNom: '',
          },
          {
            ...act(2, 'libre:7', 8, '', paris('15:20'), paris('15:40')),
            equipeNom: '',
          },
        ],
      });
      expect(violations).toEqual([
        'libre:7 — J1 : Activité n°7 (15:00–15:30) chevauche Activité n°8 (15:20–15:40) de 10 min',
      ]);
    });

    it('deux activités : jour déduit de la date de Paris (J2), ou omis sans jours', () => {
      const deuxActivites = [
        act(
          1,
          'ref:1',
          REPAS,
          'Repas',
          paris('12:00', '2026-05-24'),
          paris('12:40', '2026-05-24'),
        ),
        act(
          2,
          'ref:1',
          CHALLENGE,
          'Challenge',
          paris('12:30', '2026-05-24'),
          paris('13:00', '2026-05-24'),
        ),
      ];
      const base = { ...exempleSpec(), matches: [], activites: deuxActivites };
      expect(service.verifier(base)).toEqual([
        'Meudon — J2 : Repas (12:00–12:40) chevauche Challenge (12:30–13:00) de 10 min',
      ]);
      expect(service.verifier({ ...base, jours: [] })).toEqual([
        'Meudon : Repas (12:00–12:40) chevauche Challenge (12:30–13:00) de 10 min',
      ]);
    });

    it('match + activité sans jours configurés : le jour vient du match', () => {
      const violations = service.verifier({ ...exempleSpec(), jours: [] });
      expect(violations).toEqual(MESSAGES_EXEMPLE);
    });
  });

  describe('critère 3 — tri', () => {
    it('équipes fictives en tête, puis jour, heure, nom d’équipe', () => {
      const input = exempleSpec();
      const violations = service.verifier({
        ...input,
        equipes: [
          ...input.equipes,
          makeEquipe({
            ref: 'fictive:1',
            nom: 'Fictive 1',
            fictive: true,
            equipeId: null,
          }),
        ],
        matches: [
          ...input.matches,
          // J2, hors horaires (fin 22:20 > 22:00) : après toutes les violations du J1.
          m(40, 'ref:31', 'ref:32', paris('21:53', '2026-05-24'), 27, {
            jour: 2,
          }),
        ],
      });
      expect(violations[0]).toBe(
        '1 équipe(s) fictive(s) présente(s) dans le planning — confirmation bloquée sauf contournement explicite',
      );
      expect(violations.slice(1, 5)).toEqual(MESSAGES_EXEMPLE);
      expect(violations[5]).toBe(
        'Match n°40 (jour 2) hors horaires : fin 22:20 après la fin de la journée (22:00)',
      );
      expect(violations).toHaveLength(6);
    });

    it('même jour et même heure : ordre alphabétique français des équipes (accents)', () => {
      const equipes = [
        makeEquipe({ ref: 'ref:1', nom: 'Zurich', equipeId: null }),
        makeEquipe({ ref: 'ref:2', nom: 'Évry', equipeId: null }),
        makeEquipe({ ref: 'ref:3', nom: 'Eaubonne', equipeId: null }),
      ];
      const activites = equipes.flatMap((e, i) => [
        act(10 * i + 1, e.ref, REPAS, 'Repas', paris('12:00'), paris('12:40')),
        act(
          10 * i + 2,
          e.ref,
          CHALLENGE,
          'Challenge',
          paris('12:30'),
          paris('13:00'),
        ),
      ]);
      const violations = service.verifier({
        ...exempleSpec(),
        equipes,
        matches: [],
        activites,
      });
      expect(violations.map((v) => v.split(' — ')[0])).toEqual([
        'Eaubonne',
        'Évry',
        'Zurich',
      ]);
    });
  });

  describe('M7 — nom du groupe source dans les dépendances', () => {
    const dependance = (
      nomsGroupes?: Map<number, string>,
    ): VerificationInput => ({
      ...exempleSpec(),
      activites: [],
      matches: [
        m(1, 'ref:1', 'ref:20', paris('10:00'), 27, { groupeId: 12 }),
        m(
          2,
          'placeholder:groupe-12-rang-1',
          'placeholder:groupe-12-rang-2',
          paris('10:40'),
          27,
          {
            groupeId: 20,
            equipe1Nom: '1er Poule A',
            equipe2Nom: '2e Poule A',
          },
        ),
      ],
      delaiClotureClassementMin: 30,
      groupesPoule: new Set([12]),
      nomsGroupes,
    });

    it('groupe nommé : « Poule A » entre guillemets', () => {
      expect(service.verifier(dependance(new Map([[12, 'Poule A']])))).toEqual([
        'Match n°2 (jour 1) : commence à 10:40, avant la clôture du groupe source « Poule A » (10:57)',
      ]);
    });

    it('groupe inconnu ou sans nomsGroupes : id, texte inchangé', () => {
      const attendu = [
        'Match n°2 (jour 1) : commence à 10:40, avant la clôture du groupe source 12 (10:57)',
      ];
      expect(service.verifier(dependance())).toEqual(attendu);
      expect(service.verifier(dependance(new Map([[99, 'Autre']])))).toEqual(
        attendu,
      );
    });
  });

  describe('M8 — textes des autres règles inchangés', () => {
    it('hors horaires (avant le début)', () => {
      const violations = service.verifier({
        ...exempleSpec(),
        activites: [],
        matches: [m(3, 'ref:1', 'ref:20', paris('07:30'))],
      });
      expect(violations).toEqual([
        'Match n°3 (jour 1) hors horaires : début 07:30 avant le début de la journée (08:00)',
      ]);
    });

    it('patinoire connue : match et surfaçage', () => {
      const violations = service.verifier({
        ...exempleSpec(),
        activites: [],
        matches: [
          m(6, 'ref:1', 'ref:20', paris('11:10'), 27, { patinoire: 1 }),
        ],
        surfacages: [new SurfacageGenere(5, 1, 1, paris('11:00'), 20, 'BLOC')],
      });
      expect(violations).toEqual([
        'Jour 1, patinoire 1 : match n°6 chevauche surfaçage de 11:00 (10 min)',
      ]);
    });

    it('départs identiques au-delà du nombre de patinoires', () => {
      const violations = service.verifier({
        ...exempleSpec(),
        activites: [],
        nbPatinoires: 1,
        matches: [
          m(1, 'ref:1', 'ref:20', paris('10:00')),
          m(2, 'ref:10', 'ref:11', paris('10:00')),
        ],
      });
      expect(violations).toEqual([
        'Jour 1 : 2 matchs simultanés pour 1 patinoire(s) disponible(s)',
      ]);
    });
  });

  // Réécrit par la spec planning-violations-3 (S6) : dédoublonnage par id et
  // non plus par message ; deux refs différentes = deux violations.
  it('homonymes (violations 3/5, S6) : deux équipes homonymes dans la même situation → deux lignes de même texte', () => {
    const equipes = [
      makeEquipe({ ref: 'ref:1', nom: 'Lyon', equipeId: null }),
      makeEquipe({ ref: 'ref:2', nom: 'Lyon', equipeId: null }),
    ];
    const activites = equipes.flatMap((e, i) => [
      act(10 * i + 1, e.ref, REPAS, 'Repas', paris('12:00'), paris('12:40')),
      act(
        10 * i + 2,
        e.ref,
        CHALLENGE,
        'Challenge',
        paris('12:30'),
        paris('13:00'),
      ),
    ]);
    expect(
      service.verifier({ ...exempleSpec(), equipes, matches: [], activites }),
    ).toEqual([
      'Lyon — J1 : Repas (12:00–12:40) chevauche Challenge (12:30–13:00) de 10 min',
      'Lyon — J1 : Repas (12:00–12:40) chevauche Challenge (12:30–13:00) de 10 min',
    ]);
  });
});
