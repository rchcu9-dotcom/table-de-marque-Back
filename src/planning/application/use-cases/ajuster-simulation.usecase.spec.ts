import { NotFoundException } from '@nestjs/common';
import { AjusterSimulationUseCase } from './ajuster-simulation.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import { VerificationPlanningService } from '../services/verification-planning.service';
import { ReverificationAjustementService } from '../services/reverification-ajustement.service';
import { makeEquipe, makeMatchGenere, makeSimulationResult } from '../services/__fixtures__/planning.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';

function makeUseCase() {
  const cache = new PlanningSimulationCacheService();
  const useCase = new AjusterSimulationUseCase(
    cache,
    new ReverificationAjustementService(cache, new VerificationPlanningService()),
  );
  return { useCase, cache };
}

describe('AjusterSimulationUseCase', () => {
  it("lève NotFoundException si la simulation n'est plus en cache", () => {
    const { useCase } = makeUseCase();
    expect(() => useCase.execute(1, 'sim-1', 1, {})).toThrow(NotFoundException);
  });

  it("lève NotFoundException si le match n'existe pas dans la simulation", () => {
    const { useCase, cache } = makeUseCase();
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [makeMatchGenere({ numMatch: 1 })] }));
    expect(() => useCase.execute(1, 'sim-1', 99, {})).toThrow(NotFoundException);
  });

  it('modifie la date/heure du match ciblé et laisse les autres champs inchangés', () => {
    const { useCase, cache } = makeUseCase();
    const original = makeMatchGenere({ numMatch: 1, dateHeure: new Date('2026-05-23T09:00:00.000Z') });
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [original] }));

    const nouvelleDate = new Date('2026-05-23T10:00:00.000Z');
    const result = useCase.execute(1, 'sim-1', 1, { dateHeure: nouvelleDate });

    const ajuste = result.matches[0];
    expect(ajuste.dateHeure).toEqual(nouvelleDate);
    expect(ajuste.equipe1Ref).toBe(original.equipe1Ref);
    expect(ajuste.dureeMin).toBe(original.dureeMin);
  });

  it("résout le nom d'affichage depuis la liste des équipes quand equipe1Ref/equipe2Ref changent", () => {
    const { useCase, cache } = makeUseCase();
    const equipes = [
      makeEquipe({ ref: 'real:1', nom: 'Les Aigles' }),
      makeEquipe({ ref: 'real:2', nom: 'Les Loups' }),
      makeEquipe({ ref: 'real:3', nom: 'Les Ours' }),
    ];
    const original = makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe1Nom: 'Les Aigles', equipe2Ref: 'real:2', equipe2Nom: 'Les Loups' });
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, equipes, matches: [original] }));

    const result = useCase.execute(1, 'sim-1', 1, { equipe2Ref: 'real:3' });

    expect(result.matches[0].equipe2Ref).toBe('real:3');
    expect(result.matches[0].equipe2Nom).toBe('Les Ours');
  });

  it('met à jour le cache avec la simulation ajustée', () => {
    const { useCase, cache } = makeUseCase();
    const original = makeMatchGenere({ numMatch: 1 });
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [original] }));

    const result = useCase.execute(1, 'sim-1', 1, { dureeMin: 30 });

    expect(cache.get(1)).toBe(result);
    expect(cache.get(1)!.matches[0].dureeMin).toBe(30);
  });

  it('recalcule les violations après ajustement', () => {
    const { useCase, cache } = makeUseCase();
    // Deux matchs pour la même équipe rendus simultanés par l'ajustement → chevauchement attendu.
    const m1 = makeMatchGenere({
      numMatch: 1,
      equipe1Ref: 'real:1',
      equipe2Ref: 'real:2',
      dateHeure: new Date('2026-05-23T09:00:00.000Z'),
    });
    const m2 = makeMatchGenere({
      numMatch: 2,
      equipe1Ref: 'real:1',
      equipe2Ref: 'real:3',
      dateHeure: new Date('2026-05-23T09:30:00.000Z'),
    });
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [m1, m2] }));

    const result = useCase.execute(1, 'sim-1', 2, {
      dateHeure: new Date('2026-05-23T09:00:00.000Z'),
    });

    expect(result.violations.some((v) => v.includes(' chevauche '))).toBe(true);
  });

  it("critère 2 (violations 4/5) : avancer un match de 15 min fait apparaître le CHEVAUCHEMENT qu'il crée", () => {
    const { useCase, cache } = makeUseCase();
    // real:1 : match 1 09:00–09:27, match 2 09:40–10:07. Avancer le 2 de 15 min → 09:25, chevauche de 2 min.
    const m1 = makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: new Date('2026-05-23T09:00:00.000Z') });
    const m2 = makeMatchGenere({ numMatch: 2, equipe1Ref: 'real:1', equipe2Ref: 'real:3', dateHeure: new Date('2026-05-23T09:40:00.000Z') });
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [m1, m2] }));
    expect(cache.get(1)!.violationsDetail).toEqual([]);

    const result = useCase.execute(1, 'sim-1', 2, { dateHeure: new Date('2026-05-23T09:25:00.000Z') });

    expect(result.violationsDetail).toEqual([
      expect.objectContaining({
        id: 'CHEVAUCHEMENT:real:1:m:1+m:2',
        type: 'CHEVAUCHEMENT',
        gravite: 'bloquante',
        constateMin: 2,
      }),
    ]);
    expect(result.violationsDetail.map((v) => v.message)).toEqual(result.violations);
  });

  it("l'ajustement d'un match est annulable : l'état précédent est mémorisé (J3)", () => {
    const { useCase, cache } = makeUseCase();
    const avant = makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [makeMatchGenere({ numMatch: 1 })] });
    cache.set(1, avant);
    expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);

    useCase.execute(1, 'sim-1', 1, { dureeMin: 30 });

    expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
    expect(cache.annulerAjustement(1, 'sim-1')).toBe(avant);
    expect(cache.get(1)).toBe(avant);
  });
});

describe('AjusterSimulationUseCase — ordonnancement sur la patinoire (O14)', () => {
  it('recopie refVainqueurProduit, groupeId, refPerdantProduit et patinoire ; conserve les surfaçages', () => {
    const { useCase, cache } = makeUseCase();
    const original = makeMatchGenere({
      numMatch: 33,
      groupeId: 14,
      refVainqueurProduit: 'placeholder:groupe-14-rang-1',
      refPerdantProduit: 'placeholder:groupe-14-rang-2',
      patinoire: 1,
    });
    const surfacages = [new SurfacageGenere(5, 1, 1, new Date('2026-05-23T10:48:00.000Z'), 20, 'BLOC')];
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [original], surfacages }));

    const result = useCase.execute(1, 'sim-1', 33, { dureeMin: 30 });

    expect(result.matches[0]).toMatchObject({
      dureeMin: 30,
      groupeId: 14,
      refVainqueurProduit: 'placeholder:groupe-14-rang-1',
      refPerdantProduit: 'placeholder:groupe-14-rang-2',
      patinoire: 1,
    });
    expect(result.surfacages).toBe(surfacages);
    expect(cache.get(1)!.surfacages).toBe(surfacages);
  });

  it('un match déplacé sur un surfaçage de sa patinoire est signalé', () => {
    const { useCase, cache } = makeUseCase();
    const match = makeMatchGenere({ numMatch: 6, patinoire: 1, dateHeure: new Date('2026-05-23T11:08:00.000Z') });
    const surfacages = [new SurfacageGenere(5, 1, 1, new Date('2026-05-23T10:48:00.000Z'), 20, 'BLOC')];
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, matches: [match], surfacages }));

    const result = useCase.execute(1, 'sim-1', 6, { dateHeure: new Date('2026-05-23T10:58:00.000Z') });

    expect(result.violations).toContain('Jour 1, patinoire 1 : match n°6 chevauche surfaçage de 12:48 (10 min)');
  });
});
