import { ConflictException, NotFoundException } from '@nestjs/common';
import { AnnulerAjustementSimulationUseCase } from './annuler-ajustement-simulation.usecase';
import { AjusterSimulationUseCase } from './ajuster-simulation.usecase';
import { AjusterActiviteSimulationUseCase } from './ajuster-activite-simulation.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { makeSimulationResult } from '../services/__fixtures__/planning.fixtures';
import { exempleSpec, paris } from '../services/__fixtures__/violations-exemple.fixtures';

/** Spec planning-violations-4 (J5) — critère 3. */

function setup() {
  const input = exempleSpec();
  const verification = new VerificationPlanningService();
  const cache = new PlanningSimulationCacheService();
  const detail = verification.verifierDetail(input);
  const simulation = makeSimulationResult({
    id: 'sim-1',
    editionId: 1,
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
  const reverification = new ReverificationAjustementService(cache, verification);
  return {
    cache,
    simulation,
    annuler: new AnnulerAjustementSimulationUseCase(cache),
    ajusterActivite: new AjusterActiviteSimulationUseCase(cache, reverification),
    ajusterMatch: new AjusterSimulationUseCase(cache, reverification),
  };
}

describe('AnnulerAjustementSimulationUseCase', () => {
  it("critère 3 : rétablit exactement la simulation précédente (matchs, activités, violations), puis 409", () => {
    const { annuler, ajusterActivite, simulation, cache } = setup();
    const ajustee = ajusterActivite.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });
    expect(ajustee.violations).toHaveLength(3);

    const restauree = annuler.execute(1, 'sim-1');

    expect(restauree).toBe(simulation);
    expect(restauree.matches).toBe(simulation.matches);
    expect(restauree.activites).toBe(simulation.activites);
    expect(restauree.violations).toHaveLength(4);
    expect(restauree.violationsDetail).toBe(simulation.violationsDetail);
    expect(cache.get(1)).toBe(simulation);

    expect(() => annuler.execute(1, 'sim-1')).toThrow(ConflictException);
    expect(() => annuler.execute(1, 'sim-1')).toThrow('Aucun ajustement à annuler');
  });

  it("annule aussi l'ajustement d'un match", () => {
    const { annuler, ajusterMatch, simulation } = setup();
    ajusterMatch.execute(1, 'sim-1', 14, { dateHeure: paris('12:30') });

    expect(annuler.execute(1, 'sim-1')).toBe(simulation);
  });

  it('un seul niveau : après deux ajustements, revient à l’état intermédiaire', () => {
    const { annuler, ajusterActivite } = setup();
    const premier = ajusterActivite.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });
    ajusterActivite.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:20') });

    expect(annuler.execute(1, 'sim-1')).toBe(premier);
    expect(() => annuler.execute(1, 'sim-1')).toThrow(ConflictException);
  });

  it('409 sans ajustement préalable', () => {
    const { annuler } = setup();
    expect(() => annuler.execute(1, 'sim-1')).toThrow(ConflictException);
  });

  it('409 après une nouvelle simulation (état mémorisé effacé)', () => {
    const { annuler, ajusterActivite, cache } = setup();
    ajusterActivite.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });
    cache.set(1, makeSimulationResult({ id: 'sim-2', editionId: 1 }));

    expect(() => annuler.execute(1, 'sim-2')).toThrow(ConflictException);
  });

  it('404 si la simulation est introuvable ou remplacée', () => {
    const { annuler, ajusterActivite, cache } = setup();
    ajusterActivite.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });

    expect(() => annuler.execute(1, 'autre')).toThrow(NotFoundException);
    expect(() => annuler.execute(2, 'sim-1')).toThrow(NotFoundException);
    // L'état mémorisé de sim-1 n'est pas consommé par ces appels.
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
  });
});
