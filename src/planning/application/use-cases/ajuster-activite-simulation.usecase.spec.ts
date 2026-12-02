import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AjusterActiviteSimulationUseCase } from './ajuster-activite-simulation.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import {
  ContexteVerification,
  VerificationPlanningService,
} from '../services/verification-planning.service';
import { makeSimulationResult } from '../services/__fixtures__/planning.fixtures';
import {
  REPAS,
  act,
  exempleSpec,
  paris,
} from '../services/__fixtures__/violations-exemple.fixtures';

/**
 * Spec planning-violations-4 (J2) — ajustement d'une activité ; critère 1 sur
 * la fixture des 4 violations de la feature 2 (Lyon : repas 11:15–11:47 puis
 * match n°14 à 12:00, 45 min exigées).
 */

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
  const contexte: ContexteVerification = {
    jours: input.jours,
    delaiMinActivite: input.delaiMinActivite,
    nbPatinoires: input.nbPatinoires,
  };
  cache.set(1, simulation, contexte);
  const useCase = new AjusterActiviteSimulationUseCase(
    cache,
    new ReverificationAjustementService(cache, verification),
  );
  return { useCase, cache, simulation, verification };
}

describe('AjusterActiviteSimulationUseCase', () => {
  it("critère 1 : avancer de 35 min le repas de Lyon fait disparaître son délai insuffisant (4 → 3)", () => {
    const { useCase, simulation } = setup();
    expect(simulation.violations).toHaveLength(4);
    expect(simulation.violationsDetail.map((v) => v.id)).toContain('DELAI:ref:11:a:3:ref:11+m:14');

    const result = useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });

    expect(result.violations).toHaveLength(3);
    expect(result.violationsDetail.map((v) => v.id)).not.toContain('DELAI:ref:11:a:3:ref:11+m:14');
    expect(result.violations.some((v) => v.startsWith('Lyon'))).toBe(false);
    expect(result.violationsDetail.map((v) => v.message)).toEqual(result.violations);
  });

  it('conserve la durée et ne touche pas aux autres activités ni à la simulation d’origine', () => {
    const { useCase, simulation } = setup();

    const result = useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });

    const repas = result.activites.find((a) => a.creneauId === 3)!;
    expect(repas.debut).toEqual(paris('10:40'));
    expect(repas.fin).toEqual(paris('11:12')); // 32 min, comme 11:15–11:47
    expect(repas).toMatchObject({ activiteId: REPAS, activiteLabel: 'Repas', equipeRef: 'ref:11', equipeNom: 'Lyon' });
    expect(result.activites.filter((a) => a.creneauId !== 3)).toEqual(
      simulation.activites.filter((a) => a.creneauId !== 3),
    );
    expect(simulation.activites.find((a) => a.creneauId === 3)!.debut).toEqual(paris('11:15'));
    expect(result.matches).toBe(simulation.matches);
  });

  it('déplacement libre dans la journée : la revérification signale le chevauchement créé', () => {
    const { useCase } = setup();

    // Repas de Lyon posé sur son match n°14 (12:00–12:27).
    const result = useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('12:10') });

    expect(result.violationsDetail).toContainEqual(
      expect.objectContaining({ type: 'CHEVAUCHEMENT', equipe: { ref: 'ref:11', nom: 'Lyon' } }),
    );
  });

  it('met à jour le cache et rend l’ajustement annulable', () => {
    const { useCase, cache, simulation } = setup();

    const result = useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('10:40') });

    expect(cache.get(1)).toBe(result);
    expect(cache.annulerAjustement(1, 'sim-1')).toBe(simulation);
  });

  it('404 si la simulation est introuvable ou remplacée', () => {
    const { useCase } = setup();
    expect(() => useCase.execute(1, 'autre', 3, 'ref:11', { debut: paris('10:40') })).toThrow(
      NotFoundException,
    );
    expect(() => useCase.execute(2, 'sim-1', 3, 'ref:11', { debut: paris('10:40') })).toThrow(
      NotFoundException,
    );
  });

  it("404 si le couple (créneau, équipe) n'existe pas : créneau inconnu, ou créneau d'une autre équipe", () => {
    const { useCase, cache } = setup();
    expect(() => useCase.execute(1, 'sim-1', 99, 'ref:11', { debut: paris('10:40') })).toThrow(
      NotFoundException,
    );
    // Le créneau 3 est celui de Lyon (ref:11), pas de Meudon (ref:1).
    expect(() => useCase.execute(1, 'sim-1', 3, 'ref:1', { debut: paris('10:40') })).toThrow(
      NotFoundException,
    );
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('identifie l’activité par créneau ET équipe (ref à deux-points, ex. placeholder)', () => {
    const { cache } = setup();
    const ref = 'placeholder:groupe-12-rang-1';
    cache.set(
      1,
      makeSimulationResult({
        id: 'sim-2',
        editionId: 1,
        matches: [],
        activites: [
          act(5, 'ref:1', REPAS, 'Repas', paris('12:00'), paris('12:40')),
          act(5, ref, REPAS, 'Repas', paris('12:00'), paris('12:40')),
        ],
      }),
    );
    const useCase = new AjusterActiviteSimulationUseCase(
      cache,
      new ReverificationAjustementService(cache, new VerificationPlanningService()),
    );

    const result = useCase.execute(1, 'sim-2', 5, ref, { debut: paris('13:00') });

    expect(result.activites.find((a) => a.equipeRef === ref)!.debut).toEqual(paris('13:00'));
    expect(result.activites.find((a) => a.equipeRef === 'ref:1')!.debut).toEqual(paris('12:00'));
  });

  describe('jour inchangé (J4) : date calendaire à Paris', () => {
    it('400 si le nouveau début tombe un autre jour', () => {
      const { useCase, cache } = setup();
      expect(() =>
        useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('11:15', '2026-05-24') }),
      ).toThrow(BadRequestException);
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
    });

    it('message : journée d’origine et heure refusée', () => {
      const { useCase } = setup();
      expect(() =>
        useCase.execute(1, 'sim-1', 3, 'ref:11', { debut: paris('09:00', '2026-05-24') }),
      ).toThrow(/reste dans sa journée \(2026-05-23\) : 09:00 le 2026-05-24/);
    });

    it('01:00 à Paris le même jour (22/05 23:00 UTC) : accepté', () => {
      const { useCase } = setup();
      const debut = paris('01:00');
      expect(debut.toISOString()).toBe('2026-05-22T23:00:00.000Z');
      expect(useCase.execute(1, 'sim-1', 3, 'ref:11', { debut }).activites.find((a) => a.creneauId === 3)!.debut).toEqual(debut);
    });

    it('00:30 à Paris le lendemain (même date UTC que l’origine) : refusé', () => {
      const { useCase } = setup();
      const debut = paris('00:30', '2026-05-24');
      expect(debut.toISOString().slice(0, 10)).toBe('2026-05-23');
      expect(() => useCase.execute(1, 'sim-1', 3, 'ref:11', { debut })).toThrow(BadRequestException);
    });
  });
});
