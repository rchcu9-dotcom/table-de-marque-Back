import { Logger } from '@nestjs/common';
import {
  AjusterSimulationUseCase,
  CONTEXTE_VERIFICATION_MINIMAL,
} from './ajuster-simulation.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import {
  ContexteVerification,
  VerificationPlanningService,
} from '../services/verification-planning.service';
import { DEFAULT_NB_PATINOIRES } from '../services/default-parametres';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import {
  makeActiviteGeneree,
  makeEquipesReelles,
  makeJour,
  makeMatchGenere,
  makeSimulationResult,
} from '../services/__fixtures__/planning.fixtures';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { ActiviteGeneree } from '../../domain/entities/simulation-result.entity';

/**
 * Spec planning-violations-1 : après un ajustement, la simulation est
 * revérifiée avec exactement le contexte de la simulation initiale (jours,
 * matrice de délais, patinoires, clôture des classements, groupes poule).
 */

const REPAS_ID = 1;
const d = (hhmm: string) => new Date(`2026-05-23T${hhmm}:00.000Z`);

function contexteComplet(
  overrides: Partial<ContexteVerification> = {},
): ContexteVerification {
  return {
    jours: [
      makeJour({ numeroJour: 1, heureDebut: d('09:00'), heureFin: d('21:30') }),
    ],
    delaiMinActivite: { [String(REPAS_ID)]: { match: 45 } },
    nbPatinoires: 2,
    delaiClotureClassementMin: 30,
    groupesPoule: new Set([12]),
    ...overrides,
  };
}

function setup(
  matches: MatchGenere[],
  activites: ActiviteGeneree[] = [],
  contexte: ContexteVerification | 'aucun' = contexteComplet(),
) {
  const cache = new PlanningSimulationCacheService();
  const verification = new VerificationPlanningService();
  const useCase = new AjusterSimulationUseCase(
    cache,
    new ReverificationAjustementService(cache, verification),
  );
  const simulation = makeSimulationResult({
    id: 'sim-1',
    editionId: 1,
    equipes: makeEquipesReelles(4),
    matches,
    activites,
  });
  cache.set(1, simulation, contexte === 'aucun' ? undefined : contexte);
  return { useCase, cache, verification, simulation };
}

/** Repas de l'équipe real:1, 11:00–11:30. */
const repasEquipe1 = () =>
  makeActiviteGeneree({
    creneauId: 1,
    activiteId: REPAS_ID,
    equipeRef: 'real:1',
    debut: d('11:00'),
    fin: d('11:30'),
  });

describe('AjusterSimulationUseCase — revérification avec le contexte complet (violations 1/5)', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('critère 1 — délai match ↔ activité', () => {
    it('signale un délai insuffisant entre le repas et le match avancé', () => {
      const { useCase } = setup(
        [
          makeMatchGenere({
            numMatch: 1,
            equipe1Ref: 'real:1',
            equipe2Ref: 'real:2',
            dateHeure: d('14:00'),
          }),
        ],
        [repasEquipe1()],
      );

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:40') });

      expect(result.violations).toContain(
        // Spec planning-violations-2 : 11:00 UTC = 13:00 à Paris en mai.
        "Équipe 1 — J1 : Repas (13:00–13:30) puis match n°1 contre Équipe 2 (13:40) : 10 min d'écart, 45 min exigées (il manque 35 min)",
      );
    });

    it("le même ajustement ne détectait rien avec l'ancien contexte minimal (régression couverte)", () => {
      const { useCase } = setup(
        [
          makeMatchGenere({
            numMatch: 1,
            equipe1Ref: 'real:1',
            equipe2Ref: 'real:2',
            dateHeure: d('14:00'),
          }),
        ],
        [repasEquipe1()],
        'aucun',
      );

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:40') });

      expect(result.violations.some((v) => v.includes('min exigées'))).toBe(false);
    });
  });

  describe('critère 2 — horaires de la journée', () => {
    it('signale un match déplacé après la fin de sa journée', () => {
      const { useCase } = setup([
        makeMatchGenere({
          numMatch: 7,
          jour: 1,
          dateHeure: d('14:00'),
          dureeMin: 27,
        }),
      ]);

      const result = useCase.execute(1, 'sim-1', 7, { dateHeure: d('21:20') });

      expect(
        result.violations.some(
          (v) =>
            v.startsWith('Match n°7 (jour 1) hors horaires : fin') &&
            v.includes('après la fin de la journée'),
        ),
      ).toBe(true);
    });

    it('signale un match déplacé avant le début de sa journée', () => {
      const { useCase } = setup([
        makeMatchGenere({ numMatch: 7, jour: 1, dateHeure: d('14:00') }),
      ]);

      const result = useCase.execute(1, 'sim-1', 7, { dateHeure: d('08:30') });

      expect(
        result.violations.some((v) =>
          v.includes('avant le début de la journée'),
        ),
      ).toBe(true);
    });
  });

  describe('critère 3 — clôture du groupe source', () => {
    const matchsPouleEtDemi = () => [
      // Dernier match de la poule (groupe 12) : 09:00–09:27.
      makeMatchGenere({
        numMatch: 1,
        groupeId: 12,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: d('09:00'),
        dureeMin: 27,
      }),
      // Demi alimentée par les rangs de la poule 12.
      makeMatchGenere({
        numMatch: 2,
        groupeId: 20,
        equipe1Ref: 'placeholder:groupe-12-rang-1',
        equipe2Ref: 'placeholder:groupe-12-rang-2',
        dateHeure: d('10:30'),
      }),
    ];

    it('signale une demi-finale déplacée avant la fin de sa poule + délai de clôture', () => {
      const { useCase } = setup(matchsPouleEtDemi());

      // 09:45 : après la fin brute de la poule (09:27), avant la clôture (09:57).
      const result = useCase.execute(1, 'sim-1', 2, { dateHeure: d('09:45') });

      expect(
        result.violations.some(
          (v) =>
            v.startsWith('Match n°2 (jour 1) : commence à') &&
            v.includes('avant la clôture du groupe source 12'),
        ),
      ).toBe(true);
    });

    it('sans contexte, le délai de clôture était ignoré (pas de violation à 09:45)', () => {
      const { useCase } = setup(matchsPouleEtDemi(), [], 'aucun');

      const result = useCase.execute(1, 'sim-1', 2, { dateHeure: d('09:45') });

      expect(result.violations.some((v) => v.includes('clôture'))).toBe(false);
    });
  });

  describe('critère 4 — pas de faux positif', () => {
    it('un ajustement anodin ne fait apparaître aucune violation', () => {
      const { useCase } = setup(
        [
          makeMatchGenere({
            numMatch: 1,
            equipe1Ref: 'real:1',
            equipe2Ref: 'real:2',
            dateHeure: d('14:00'),
          }),
          makeMatchGenere({
            numMatch: 2,
            equipe1Ref: 'real:3',
            equipe2Ref: 'real:4',
            dateHeure: d('15:00'),
          }),
        ],
        [repasEquipe1()],
      );

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('14:30') });

      expect(result.violations).toEqual([]);
    });

    it('produit exactement les violations d’une vérification directe avec le même contexte', () => {
      const matches = [
        makeMatchGenere({
          numMatch: 1,
          equipe1Ref: 'real:1',
          equipe2Ref: 'real:2',
          dateHeure: d('14:00'),
        }),
        makeMatchGenere({
          numMatch: 2,
          equipe1Ref: 'real:1',
          equipe2Ref: 'real:3',
          dateHeure: d('16:00'),
        }),
      ];
      const contexte = contexteComplet();
      const { useCase, verification, simulation } = setup(
        matches,
        [repasEquipe1()],
        contexte,
      );

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:50') });

      const attendu = verification.verifier({
        matches: result.matches,
        activites: simulation.activites,
        equipes: simulation.equipes,
        surfacages: simulation.surfacages,
        ...contexte,
      });
      expect(attendu.length).toBeGreaterThan(0);
      expect(result.violations).toEqual(attendu);
    });
  });

  describe('critère 5 — nombre de patinoires configuré', () => {
    // Matchs sans patinoire (règle historique des départs identiques), équipes distinctes.
    const troisMatchs = () => [
      makeMatchGenere({
        numMatch: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: d('10:00'),
      }),
      makeMatchGenere({
        numMatch: 2,
        equipe1Ref: 'real:3',
        equipe2Ref: 'real:4',
        dateHeure: d('10:00'),
      }),
      makeMatchGenere({
        numMatch: 3,
        equipe1Ref: 'real:5',
        equipe2Ref: 'real:6',
        dateHeure: d('12:00'),
      }),
    ];

    it('2 patinoires : deux matchs simultanés après ajustement ne sont pas signalés', () => {
      const { useCase } = setup([
        makeMatchGenere({
          numMatch: 1,
          equipe1Ref: 'real:1',
          equipe2Ref: 'real:2',
          dateHeure: d('10:00'),
        }),
        makeMatchGenere({
          numMatch: 2,
          equipe1Ref: 'real:3',
          equipe2Ref: 'real:4',
          dateHeure: d('12:00'),
        }),
      ]);

      const result = useCase.execute(1, 'sim-1', 2, { dateHeure: d('10:00') });

      expect(result.violations.some((v) => v.includes('simultanés'))).toBe(
        false,
      );
    });

    it('2 patinoires : un 3e match simultané est signalé (la valeur par défaut, 3, ne le serait pas)', () => {
      expect(DEFAULT_NB_PATINOIRES).toBe(3);
      const { useCase } = setup(troisMatchs());

      const result = useCase.execute(1, 'sim-1', 3, { dateHeure: d('10:00') });

      expect(result.violations).toContain(
        'Jour 1 : 3 matchs simultanés pour 2 patinoire(s) disponible(s)',
      );
    });

    it('sans contexte, la valeur par défaut est utilisée : 3 matchs simultanés non signalés', () => {
      const { useCase } = setup(troisMatchs(), [], 'aucun');

      const result = useCase.execute(1, 'sim-1', 3, { dateHeure: d('10:00') });

      expect(result.violations.some((v) => v.includes('simultanés'))).toBe(
        false,
      );
    });
  });

  describe('conservation du contexte entre ajustements (A6)', () => {
    it('le contexte reste en cache après un ajustement : un second ajustement détecte encore un délai', () => {
      const { useCase, cache } = setup(
        [
          makeMatchGenere({
            numMatch: 1,
            equipe1Ref: 'real:1',
            equipe2Ref: 'real:2',
            dateHeure: d('14:00'),
          }),
          makeMatchGenere({
            numMatch: 2,
            equipe1Ref: 'real:3',
            equipe2Ref: 'real:4',
            dateHeure: d('15:00'),
          }),
        ],
        [repasEquipe1()],
      );

      useCase.execute(1, 'sim-1', 2, { dateHeure: d('15:30') });
      expect(cache.getContexteVerification(1, 'sim-1')).not.toBeNull();

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:40') });

      expect(result.violations.some((v) => v.includes('min exigées'))).toBe(true);
      expect(cache.getContexteVerification(1, 'sim-1')).toEqual(
        contexteComplet(),
      );
      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('repli sans contexte (A7)', () => {
    it('revérifie avec le contexte minimal, avertit dans les logs et ne mémorise pas le repli', () => {
      const { useCase, cache, verification } = setup(
        [makeMatchGenere({ numMatch: 1, dateHeure: d('14:00') })],
        [],
        'aucun',
      );
      const verifier = jest.spyOn(verification, 'verifierDetail');

      useCase.execute(1, 'sim-1', 1, { dateHeure: d('15:00') });

      expect(verifier).toHaveBeenCalledWith(
        expect.objectContaining(CONTEXTE_VERIFICATION_MINIMAL),
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('sim-1');
      expect(warn.mock.calls[0][0]).toContain('édition 1');
      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();

      // Le repli n'étant pas mémorisé, l'avertissement réapparaît.
      useCase.execute(1, 'sim-1', 1, { dateHeure: d('16:00') });
      expect(warn).toHaveBeenCalledTimes(2);
    });

    it('CONTEXTE_VERIFICATION_MINIMAL reprend les contrôles d’avant la feature', () => {
      expect(CONTEXTE_VERIFICATION_MINIMAL).toEqual({
        jours: [],
        delaiMinActivite: null,
        nbPatinoires: DEFAULT_NB_PATINOIRES,
      });
    });
  });

  describe('violations structurées après ajustement (spec planning-violations-3, critère 2)', () => {
    const matchEquipe1 = () =>
      makeMatchGenere({
        numMatch: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: d('14:00'),
      });

    it('renvoie violationsDetail aligné sur violations (message === violations[i])', () => {
      const { useCase } = setup([matchEquipe1()], [repasEquipe1()]);

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:40') });

      expect(result.violationsDetail.length).toBeGreaterThan(0);
      expect(result.violationsDetail.map((v) => v.message)).toEqual(
        result.violations,
      );
      expect(result.violationsDetail).toContainEqual(
        expect.objectContaining({
          id: 'DELAI:real:1:a:1:real:1+m:1',
          type: 'DELAI',
          gravite: 'avertissement',
          exigeMin: 45,
          constateMin: 10,
          manqueMin: 35,
        }),
      );
    });

    it('à jour : remplace le détail de la simulation initiale, puis disparaît quand le conflit est résolu', () => {
      const { useCase, cache } = setup([matchEquipe1()], [repasEquipe1()]);

      const enConflit = useCase.execute(1, 'sim-1', 1, {
        dateHeure: d('11:40'),
      });
      expect(enConflit.violationsDetail.map((v) => v.type)).toContain('DELAI');
      expect(cache.getById(1, 'sim-1')?.violationsDetail).toEqual(
        enConflit.violationsDetail,
      );

      const resolu = useCase.execute(1, 'sim-1', 1, { dateHeure: d('14:00') });
      expect(resolu.violations).toEqual([]);
      expect(resolu.violationsDetail).toEqual([]);
      expect(cache.getById(1, 'sim-1')?.violationsDetail).toEqual([]);
    });

    it('identique à verifierDetail direct avec le même contexte', () => {
      const contexte = contexteComplet();
      const { useCase, verification, simulation } = setup(
        [matchEquipe1()],
        [repasEquipe1()],
        contexte,
      );

      const result = useCase.execute(1, 'sim-1', 1, { dateHeure: d('11:40') });

      expect(result.violationsDetail).toEqual(
        verification.verifierDetail({
          matches: result.matches,
          activites: simulation.activites,
          equipes: simulation.equipes,
          surfacages: simulation.surfacages,
          ...contexte,
        }),
      );
    });

    it('une seule vérification par ajustement', () => {
      const { useCase, verification } = setup([matchEquipe1()]);
      const detail = jest.spyOn(verification, 'verifierDetail');
      const texte = jest.spyOn(verification, 'verifier');

      useCase.execute(1, 'sim-1', 1, { dateHeure: d('15:00') });

      expect(detail).toHaveBeenCalledTimes(1);
      expect(texte).not.toHaveBeenCalled();
    });
  });
});
