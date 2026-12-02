import { Logger } from '@nestjs/common';
import {
  CONTEXTE_VERIFICATION_MINIMAL,
  ReverificationAjustementService,
} from './reverification-ajustement.service';
import { CONTEXTE_VERIFICATION_MINIMAL as REEXPORT } from '../use-cases/ajuster-simulation.usecase';
import { PlanningSimulationCacheService } from './planning-simulation-cache.service';
import {
  ContexteVerification,
  VerificationPlanningService,
} from './verification-planning.service';
import { DEFAULT_NB_PATINOIRES } from './default-parametres';
import {
  makeActiviteGeneree,
  makeEquipesReelles,
  makeJour,
  makeMatchGenere,
  makeSimulationResult,
} from './__fixtures__/planning.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';

/** Spec planning-violations-4 (J1) : fin commune des ajustements. */

const d = (hhmm: string) => new Date(`2026-05-23T${hhmm}:00.000Z`);

const contexte = (): ContexteVerification => ({
  jours: [makeJour({ numeroJour: 1, heureDebut: d('09:00'), heureFin: d('21:30') })],
  delaiMinActivite: { '1': { match: 45 } },
  nbPatinoires: 2,
  delaiClotureClassementMin: 30,
  groupesPoule: new Set([12]),
});

function setup(avecContexte = true) {
  const cache = new PlanningSimulationCacheService();
  const verification = new VerificationPlanningService();
  const service = new ReverificationAjustementService(cache, verification);
  const simulation = makeSimulationResult({
    id: 'sim-1',
    editionId: 1,
    generatedAt: new Date('2026-09-05T10:00:00.000Z'),
    score: { penalty: 7, slack: 3 },
    equipes: makeEquipesReelles(2),
    matches: [
      makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: d('14:00') }),
    ],
    activites: [
      makeActiviteGeneree({ creneauId: 1, activiteId: 1, equipeRef: 'real:1', debut: d('11:00'), fin: d('11:30') }),
    ],
    surfacages: [new SurfacageGenere(5, 1, 1, d('16:00'), 20, 'BLOC')],
    mode: { parametresParDefautUtilises: ['nbPoules'], effectifComplete: true },
  });
  cache.set(1, simulation, avecContexte ? contexte() : undefined);
  return { cache, verification, service, simulation };
}

describe('ReverificationAjustementService', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('conserve id, generatedAt, score, mode, équipes et surfaçages ; remplace seulement ce qui est fourni', () => {
    const { service, simulation } = setup();
    const matches = [makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: d('15:00') })];

    const result = service.appliquer(1, simulation, { matches });

    expect(result).not.toBe(simulation);
    expect(result.id).toBe('sim-1');
    expect(result.generatedAt).toBe(simulation.generatedAt);
    expect(result.score).toBe(simulation.score);
    expect(result.mode).toBe(simulation.mode);
    expect(result.equipes).toBe(simulation.equipes);
    expect(result.surfacages).toBe(simulation.surfacages);
    expect(result.matches).toBe(matches);
    expect(result.activites).toBe(simulation.activites);
  });

  it('activités fournies : matchs inchangés', () => {
    const { service, simulation } = setup();
    const activites = [{ ...simulation.activites[0], debut: d('12:00'), fin: d('12:30') }];

    const result = service.appliquer(1, simulation, { activites });

    expect(result.activites).toBe(activites);
    expect(result.matches).toBe(simulation.matches);
  });

  it('revérifie avec le contexte complet du cache : un seul verifierDetail, violations alignées', () => {
    const { service, simulation, verification } = setup();
    const detail = jest.spyOn(verification, 'verifierDetail');
    const texte = jest.spyOn(verification, 'verifier');
    // Repas 11:00–11:30 puis match à 11:40 : délai de 10 min pour 45 exigées.
    const matches = [makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: d('11:40') })];

    const result = service.appliquer(1, simulation, { matches });

    expect(detail).toHaveBeenCalledTimes(1);
    expect(texte).not.toHaveBeenCalled();
    expect(detail.mock.calls[0][0]).toMatchObject({
      nbPatinoires: 2,
      delaiClotureClassementMin: 30,
      delaiMinActivite: { '1': { match: 45 } },
      surfacages: simulation.surfacages,
      equipes: simulation.equipes,
    });
    expect(result.violationsDetail.map((v) => v.type)).toContain('DELAI');
    expect(result.violationsDetail.map((v) => v.message)).toEqual(result.violations);
    expect(warn).not.toHaveBeenCalled();
  });

  it('enregistre comme ajustement annulable, avec le contexte', () => {
    const { service, simulation, cache } = setup();

    const result = service.appliquer(1, simulation, {});

    expect(cache.get(1)).toBe(result);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
    expect(cache.getContexteVerification(1, 'sim-1')!.nbPatinoires).toBe(2);
    expect(cache.annulerAjustement(1, 'sim-1')).toBe(simulation);
  });

  it('sans contexte en cache : repli minimal, avertissement, repli non mémorisé', () => {
    const { service, simulation, verification, cache } = setup(false);
    const detail = jest.spyOn(verification, 'verifierDetail');

    service.appliquer(1, simulation, {});

    expect(detail).toHaveBeenCalledWith(expect.objectContaining(CONTEXTE_VERIFICATION_MINIMAL));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('sim-1');
    expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
  });

  it('CONTEXTE_VERIFICATION_MINIMAL : contrôles d’avant la feature 1, ré-exporté par le use case de match', () => {
    expect(CONTEXTE_VERIFICATION_MINIMAL).toEqual({
      jours: [],
      delaiMinActivite: null,
      nbPatinoires: DEFAULT_NB_PATINOIRES,
    });
    expect(REEXPORT).toBe(CONTEXTE_VERIFICATION_MINIMAL);
  });
});

/** Spec planning-violations-5 (K1) : vérification à blanc et score recalculé. */
describe('ReverificationAjustementService — vérification à blanc (feature 5)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const matchA = (hhmm: string) => [
    makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: d(hhmm) }),
  ];

  it('mêmes violations que appliquer, avec le contexte complet', () => {
    const { service, simulation, verification } = setup();
    const detail = jest.spyOn(verification, 'verifierDetail');

    const aBlanc = service.verifierABlanc(1, simulation, { matches: matchA('11:40') });

    expect(detail.mock.calls[0][0]).toMatchObject({ delaiMinActivite: { '1': { match: 45 } }, nbPatinoires: 2 });
    expect(aBlanc).toEqual(service.appliquer(1, simulation, { matches: matchA('11:40') }).violationsDetail);
    expect(aBlanc.map((v) => v.type)).toContain('DELAI');
  });

  it('n’écrit rien dans le cache : simulation courante inchangée, rien à annuler', () => {
    const { service, simulation, cache } = setup();

    service.verifierABlanc(1, simulation, { matches: matchA('11:40') });

    expect(cache.get(1)).toBe(simulation);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('ne modifie pas la simulation fournie', () => {
    const { service, simulation } = setup();
    const matchesAvant = simulation.matches;
    const violationsAvant = simulation.violationsDetail;

    service.verifierABlanc(1, simulation, {
      activites: [{ ...simulation.activites[0], debut: d('13:30'), fin: d('14:00') }],
    });

    expect(simulation.matches).toBe(matchesAvant);
    expect(simulation.violationsDetail).toBe(violationsAvant);
    expect(simulation.activites[0].debut).toEqual(d('11:00'));
  });

  it('sans contexte en cache : repli minimal, sans avertissement ni écriture', () => {
    const { service, simulation, verification, cache } = setup(false);
    const detail = jest.spyOn(verification, 'verifierDetail');

    service.verifierABlanc(1, simulation, {});

    expect(detail).toHaveBeenCalledWith(expect.objectContaining(CONTEXTE_VERIFICATION_MINIMAL));
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('contexte() : celui du cache, sinon le repli minimal', () => {
    expect(setup().service.contexte(1, 'sim-1').nbPatinoires).toBe(2);
    expect(setup(false).service.contexte(1, 'sim-1')).toBe(CONTEXTE_VERIFICATION_MINIMAL);
  });

  it('appliquer avec un score : score remplacé, annulable', () => {
    const { service, simulation, cache } = setup();

    const result = service.appliquer(1, simulation, { score: { penalty: 2, slack: 9 } });

    expect(result.score).toEqual({ penalty: 2, slack: 9 });
    expect(cache.annulerAjustement(1, 'sim-1')!.score).toEqual({ penalty: 7, slack: 3 });
  });
});
