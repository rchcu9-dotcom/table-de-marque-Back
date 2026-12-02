import { BadRequestException } from '@nestjs/common';
import { ImporterSimulationUseCase } from './importer-simulation.usecase';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { versFichierSimulation } from '../services/simulation-fichier';
import { buildDefaultMinGap } from '../services/default-parametres';
import {
  makeActiviteCatalogue,
  makeActiviteGeneree,
  makeCreneauActivite,
  makeEquipesReelles,
  makeJour,
  makeMatchGenere,
  makeParametresSportifs,
  makeSimulationResult,
} from '../services/__fixtures__/planning.fixtures';

const REPAS = 10;
const CHALLENGE = 20;

function setup(over: { jours?: ReturnType<typeof makeJour>[]; graphe?: any } = {}) {
  const cache = new PlanningSimulationCacheService();
  const equipesSimulation = {
    resoudre: jest.fn().mockResolvedValue({
      equipes: makeEquipesReelles(2),
      nbFictif: 0,
      affectationParPlace: new Map(),
      nbNonSynchronisees: 0,
    }),
  };
  const getFormatGraphe = {
    execute: jest.fn().mockResolvedValue(over.graphe ?? { phases: [], groupes: [] }),
  };
  const useCase = new ImporterSimulationUseCase(
    { findByEdition: jest.fn().mockResolvedValue(over.jours ?? [makeJour()]) } as any,
    {
      findLibresByEdition: jest.fn().mockResolvedValue([
        makeCreneauActivite({ id: 1, activiteId: REPAS }),
      ]),
    } as any,
    { execute: jest.fn().mockResolvedValue(makeParametresSportifs({ nbPatinoires: 1 })) } as any,
    {
      execute: jest.fn().mockResolvedValue([
        makeActiviteCatalogue({ id: REPAS, label: 'Repas' }),
        makeActiviteCatalogue({ id: CHALLENGE, label: 'Challenge' }),
      ]),
    } as any,
    equipesSimulation as any,
    new VerificationPlanningService(),
    cache,
    getFormatGraphe as any,
  );
  return { useCase, cache, equipesSimulation };
}

function fichier(activiteDebut = '2026-05-23T11:00:00.000Z') {
  const debut = new Date(activiteDebut);
  const sim = makeSimulationResult({
    matches: [makeMatchGenere({ numMatch: 1, patinoire: 1 })],
    activites: [
      makeActiviteGeneree({
        creneauId: 1,
        activiteId: REPAS,
        debut,
        fin: new Date(debut.getTime() + 40 * 60_000),
      }),
    ],
  });
  return JSON.parse(JSON.stringify(versFichierSimulation(sim)));
}

describe('ImporterSimulationUseCase', () => {
  it('met en cache une nouvelle simulation revérifiée', async () => {
    const { useCase, cache } = setup();
    // Repas 11:00 → 11:40 UTC alors que le match finit à 09:27 : aucun conflit.
    const result = await useCase.execute(1, fichier());
    expect(result.id).not.toBe('sim-1');
    expect(result.violations).toEqual([]);
    expect(cache.get(1)).toBe(result);
    expect(cache.peutAnnuler(1, result.id)).toBe(false);
    // Contexte conservé pour les ajustements suivants (CA5).
    expect(cache.getContexteVerification(1, result.id)).toMatchObject({
      nbPatinoires: 1,
      delaiMinActivite: buildDefaultMinGap(REPAS, CHALLENGE),
    });
  });

  it('recalcule les violations avec la matrice de délais', async () => {
    const { useCase } = setup();
    // Repas 09:10 UTC pendant le match 09:00–09:27 : chevauchement signalé.
    const result = await useCase.execute(1, fichier('2026-05-23T09:10:00.000Z'));
    expect(result.violations).toEqual([
      expect.stringContaining('chevauche'),
    ]);
  });

  it("résout l'effectif avec le nb d'équipes du fichier", async () => {
    const { useCase, equipesSimulation } = setup();
    await useCase.execute(1, fichier());
    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(1, 2, null);
  });

  it('CA2 : refus 400 sans toucher la simulation courante', async () => {
    const { useCase, cache } = setup();
    const courante = makeSimulationResult({ id: 'courante' });
    cache.set(1, courante);
    const f = fichier();
    f.editionId = 7;
    await expect(useCase.execute(1, f)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(cache.get(1)).toBe(courante);
  });

  it('refuse un import sans jours configurés', async () => {
    const { useCase } = setup({ jours: [] });
    await expect(useCase.execute(1, fichier())).rejects.toThrow(
      'aucun jour de compétition',
    );
  });
});
