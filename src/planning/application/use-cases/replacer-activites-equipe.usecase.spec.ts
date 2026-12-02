import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ReplacerActivitesEquipeUseCase } from './replacer-activites-equipe.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { PlacementActivitesService } from '../services/placement-activites.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import {
  CHALLENGE,
  EQUIPES,
  REPAS,
  act,
  exempleSpec,
  paris,
} from '../services/__fixtures__/violations-exemple.fixtures';
import {
  makeCreneauActivite,
  makeSimulationResult,
} from '../services/__fixtures__/planning.fixtures';
import { CreneauActivite } from '../../domain/entities/creneau-activite.entity';

/**
 * Spec planning-violations-5 (K7, K8) : replacement des activités d'une
 * équipe un jour donné, critères 4 et 5.
 *
 * Fixture : les 4 violations réelles, plus le Repas de Tours (09:50, créneau
 * 31). Lyon (Repas 11:15 puis match 12:00, 45 min exigées) a une place libre
 * à 10:00 (créneau 32). Le créneau 1 (Neuilly, 09:27) et le 31 (Tours) sont
 * plus tôt et aussi sans pénalité : ils ne doivent jamais être pris.
 */

const J1_DATE = new Date('2026-05-23T00:00:00.000Z');
const creneau = (id: number, activiteId: number, debut: string, dureeMin: number) =>
  makeCreneauActivite({ id, activiteId, date: J1_DATE, heureDebut: paris(debut), dureeMin });

const CRENEAUX_SIMULATION = [
  creneau(1, REPAS, '09:27', 40),
  creneau(2, CHALLENGE, '10:36', 30),
  creneau(3, REPAS, '11:15', 32),
  creneau(4, CHALLENGE, '13:00', 29),
  creneau(31, REPAS, '09:50', 32),
];
const LIBRE_LYON = creneau(32, REPAS, '10:00', 32);

function setup(creneauxLibres: CreneauActivite[] = [...CRENEAUX_SIMULATION, LIBRE_LYON]) {
  const cache = new PlanningSimulationCacheService();
  const verification = new VerificationPlanningService();
  const reverification = new ReverificationAjustementService(cache, verification);
  const placement = new PlacementActivitesService();
  const repository = { findLibresByEdition: jest.fn().mockResolvedValue(creneauxLibres) };
  const useCase = new ReplacerActivitesEquipeUseCase(cache, reverification, placement, repository as any);

  const input = exempleSpec();
  input.activites = [...input.activites, act(31, 'ref:32', REPAS, 'Repas', paris('09:50'), paris('10:22'))];
  const detail = verification.verifierDetail(input);
  const simulation = makeSimulationResult({
    id: 'sim-1',
    equipes: input.equipes,
    matches: input.matches,
    activites: input.activites,
    score: { penalty: 500, slack: 50 },
    violations: detail.map((v) => v.message),
    violationsDetail: detail,
  });
  const contexte = {
    jours: input.jours,
    delaiMinActivite: input.delaiMinActivite,
    nbPatinoires: input.nbPatinoires,
  };
  cache.set(1, simulation, contexte);
  return { cache, useCase, simulation, placement, repository, contexte };
}

const violationsDe = (ref: string, v: { equipe: { ref: string } | null }[]) =>
  v.filter((x) => x.equipe?.ref === ref);

describe('ReplacerActivitesEquipeUseCase', () => {
  it('la fixture : 4 violations, dont un délai pour Lyon', () => {
    const { simulation } = setup();

    expect(simulation.violations).toHaveLength(4);
    expect(violationsDe('ref:11', simulation.violationsDetail).map((v) => v.type)).toEqual(['DELAI']);
  });

  it('critère 4 : place libre → violations de Lyon supprimées, compteur 4 → 3', async () => {
    const { useCase, cache } = setup();

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(resultat.applique).toBe(true);
    expect(resultat.message).toBe('Activités de Lyon replacées (J1) : Repas 11:15 → 10:00');
    expect(violationsDe('ref:11', resultat.simulation.violationsDetail)).toEqual([]);
    expect(resultat.simulation.violations).toHaveLength(3);
    expect(resultat.simulation.violations).toEqual(resultat.simulation.violationsDetail.map((v) => v.message));
    const repasLyon = resultat.simulation.activites.find((a) => a.equipeRef === 'ref:11');
    expect(repasLyon).toMatchObject({
      creneauId: 32,
      activiteLabel: 'Repas',
      equipeNom: 'Lyon',
      debut: paris('10:00'),
      fin: paris('10:32'),
    });
    expect(cache.get(1)).toBe(resultat.simulation);
  });

  it('critère 4 : aucun match ni activité des autres équipes modifié', async () => {
    const { useCase, simulation } = setup();

    const { simulation: apres } = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(apres.matches).toBe(simulation.matches);
    const autresAvant = simulation.activites.filter((a) => a.equipeRef !== 'ref:11');
    const autresApres = apres.activites.filter((a) => a.equipeRef !== 'ref:11');
    expect(autresApres).toHaveLength(autresAvant.length);
    autresApres.forEach((a, i) => expect(a).toBe(autresAvant[i]));
    expect(apres.activites).toHaveLength(simulation.activites.length);
  });

  it('le créneau d’une autre équipe n’est jamais pris (ni Neuilly à 09:27, ni Tours à 09:50)', async () => {
    const { useCase, repository } = setup();

    const { simulation: apres } = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(repository.findLibresByEdition).toHaveBeenCalledWith(1);
    const ids = apres.activites.map((a) => a.creneauId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(apres.activites.find((a) => a.equipeRef === 'ref:11')!.creneauId).not.toBe(1);
    expect(apres.activites.find((a) => a.equipeRef === 'ref:11')!.creneauId).not.toBe(31);
  });

  it('score recalculé pour ce jour par différence', async () => {
    const { useCase, simulation, placement, contexte } = setup();
    const scoreJour = (activites: typeof simulation.activites) =>
      placement.evaluerJour({
        refs: EQUIPES.map((e) => e.ref),
        matchesDuJour: simulation.matches,
        assignations: activites,
        delaiMinActivite: contexte.delaiMinActivite,
      });

    const { simulation: apres } = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    const avant = scoreJour(simulation.activites);
    const ensuite = scoreJour(apres.activites);
    expect(ensuite.penalty).toBeLessThan(avant.penalty);
    expect(apres.score.penalty).toBeCloseTo(500 - avant.penalty + ensuite.penalty);
    expect(apres.score.slack).toBeCloseTo(50 - avant.slack + ensuite.slack);
  });

  it('critère 5 : le replacement s’annule d’un pas', async () => {
    const { useCase, cache, simulation } = setup();

    await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
    expect(cache.annulerAjustement(1, 'sim-1')).toBe(simulation);
    expect(cache.get(1)).toBe(simulation);
  });

  it('aucune place meilleure (seul le créneau actuel) : non appliqué, cache inchangé', async () => {
    const { useCase, cache, simulation } = setup(CRENEAUX_SIMULATION);

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(resultat).toEqual({
      applique: false,
      message: "Aucune place n'améliore la situation de Lyon le J1 : simulation inchangée.",
      simulation,
    });
    expect(cache.get(1)).toBe(simulation);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('place différente mais pire (créneau actuel disparu) : non appliqué', async () => {
    const sansActuel = CRENEAUX_SIMULATION.filter((c) => c.id !== 3);
    const { useCase, cache, simulation } = setup([...sansActuel, creneau(40, REPAS, '11:20', 32)]);

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(resultat.applique).toBe(false);
    expect(resultat.simulation).toBe(simulation);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
  });

  it('autant de violations mais pénalité du jour plus faible : appliqué', async () => {
    const sansActuel = CRENEAUX_SIMULATION.filter((c) => c.id !== 3);
    // 10:50–11:22 puis match à 12:00 : 38 min pour 45, toujours un délai.
    const { useCase } = setup([...sansActuel, creneau(41, REPAS, '10:50', 32)]);

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(resultat.applique).toBe(true);
    expect(resultat.simulation.violations).toHaveLength(4);
    expect(resultat.simulation.score.penalty).toBeLessThan(500);
  });

  it('équipe sans activité ce jour-là : non appliqué', async () => {
    const { useCase, cache, simulation } = setup();

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 2);

    expect(resultat.applique).toBe(false);
    expect(resultat.message).toBe('Aucune activité de Lyon le J2 : simulation inchangée.');
    expect(cache.get(1)).toBe(simulation);
  });

  it('404 si la simulation est introuvable', async () => {
    const { useCase } = setup();

    await expect(useCase.execute(1, 'autre', 'ref:11', 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('400 si le jour est inconnu', async () => {
    const { useCase } = setup();

    await expect(useCase.execute(1, 'sim-1', 'ref:11', 5)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('sans jours en contexte : date du jour tirée d’un match du jour', async () => {
    const { useCase, cache, simulation } = setup();
    cache.set(1, simulation, { jours: [], delaiMinActivite: { [String(REPAS)]: { match: 45 } }, nbPatinoires: 3 });

    const resultat = await useCase.execute(1, 'sim-1', 'ref:11', 1);

    expect(resultat.applique).toBe(true);
  });
});
