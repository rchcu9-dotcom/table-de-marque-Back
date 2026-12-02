import { NotFoundException } from '@nestjs/common';
import { GetSuggestionsCorrectionUseCase } from './get-suggestions-correction.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { SuggestionsCorrectionService } from '../services/suggestions-correction.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { exempleSpec } from '../services/__fixtures__/violations-exemple.fixtures';
import { makeSimulationResult } from '../services/__fixtures__/planning.fixtures';
import { ViolationPlanning } from '../../domain/entities/violation-planning.entity';

/** Spec planning-violations-5 (K2) : suggestions à la demande, lecture seule. */

const ID_LYON = 'DELAI:ref:11:a:3:ref:11+m:14';

function setup(violationsEnPlus: ViolationPlanning[] = []) {
  const cache = new PlanningSimulationCacheService();
  const verification = new VerificationPlanningService();
  const reverification = new ReverificationAjustementService(cache, verification);
  const suggestions = new SuggestionsCorrectionService();
  const useCase = new GetSuggestionsCorrectionUseCase(cache, reverification, suggestions);

  const input = exempleSpec();
  const detail = [...verification.verifierDetail(input), ...violationsEnPlus];
  const simulation = makeSimulationResult({
    id: 'sim-1',
    equipes: input.equipes,
    matches: input.matches,
    activites: input.activites,
    violations: detail.map((v) => v.message),
    violationsDetail: detail,
  });
  cache.set(1, simulation, {
    jours: input.jours,
    delaiMinActivite: input.delaiMinActivite,
    nbPatinoires: input.nbPatinoires,
  });
  return { cache, useCase, simulation, suggestions, verification };
}

describe('GetSuggestionsCorrectionUseCase', () => {
  it('critère 1 : suggestions de la violation Lyon, la première « Avancer le Repas de 35 min »', () => {
    const { useCase } = setup();

    const resultat = useCase.execute(1, 'sim-1', ID_LYON);

    expect(resultat[0]).toMatchObject({
      libelle: 'Avancer le Repas de Lyon de 35 min (11:15 → 10:40)',
      delta: { avant: 4, apres: 3 },
    });
  });

  it('utilise le contexte en cache (matrice des délais) pour vérifier à blanc', () => {
    const { useCase, verification } = setup();
    const detail = jest.spyOn(verification, 'verifierDetail');

    useCase.execute(1, 'sim-1', ID_LYON);

    expect(detail).toHaveBeenCalled();
    for (const [input] of detail.mock.calls) {
      expect(input.delaiMinActivite).toEqual({ '1': { match: 45 }, '2': { match: 60 } });
      expect(input.nbPatinoires).toBe(3);
    }
  });

  it('n’écrit rien dans le cache', () => {
    const { useCase, cache, simulation } = setup();

    useCase.execute(1, 'sim-1', ID_LYON);

    expect(cache.get(1)).toBe(simulation);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('404 si la simulation est introuvable ou remplacée', () => {
    const { useCase } = setup();

    expect(() => useCase.execute(1, 'autre', ID_LYON)).toThrow(NotFoundException);
    expect(() => useCase.execute(2, 'sim-1', ID_LYON)).toThrow(NotFoundException);
  });

  it('404 si la violation n’est pas dans la simulation', () => {
    const { useCase } = setup();

    expect(() => useCase.execute(1, 'sim-1', 'DELAI:inconnue')).toThrow(NotFoundException);
  });

  it('[] pour les types hors DELAI et CHEVAUCHEMENT, sans calcul', () => {
    const horsHoraires: ViolationPlanning = {
      id: 'HORS_HORAIRES:m:14',
      type: 'HORS_HORAIRES',
      gravite: 'avertissement',
      jour: 1,
      equipe: null,
      elements: [],
      exigeMin: null,
      constateMin: null,
      manqueMin: null,
      message: 'Match n°14 hors horaires',
    };
    const { useCase, suggestions } = setup([horsHoraires]);
    const suggerer = jest.spyOn(suggestions, 'suggerer');

    expect(useCase.execute(1, 'sim-1', 'HORS_HORAIRES:m:14')).toEqual([]);
    expect(suggerer).not.toHaveBeenCalled();
  });
});
