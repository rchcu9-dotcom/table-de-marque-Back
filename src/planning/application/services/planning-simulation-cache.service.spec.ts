import { PlanningSimulationCacheService } from './planning-simulation-cache.service';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';
import { ContexteVerification } from './verification-planning.service';
import { makeJour } from './__fixtures__/planning.fixtures';

function makeResult(id: string, editionId: number): SimulationResult {
  return new SimulationResult(
    id,
    editionId,
    new Date('2026-09-05T10:00:00.000Z'),
    { penalty: 0, slack: 0 },
    [],
    [],
    [],
    [],
    { parametresParDefautUtilises: [], effectifComplete: false },
  );
}

describe('PlanningSimulationCacheService', () => {
  let cache: PlanningSimulationCacheService;

  beforeEach(() => {
    cache = new PlanningSimulationCacheService();
  });

  it('retourne null si aucune simulation en cache pour une édition', () => {
    expect(cache.get(1)).toBeNull();
  });

  it('retourne la simulation stockée pour une édition', () => {
    const result = makeResult('sim-1', 1);
    cache.set(1, result);
    expect(cache.get(1)).toBe(result);
  });

  it('remplace simplement la précédente simulation au lieu de conserver un historique', () => {
    cache.set(1, makeResult('sim-1', 1));
    const second = makeResult('sim-2', 1);
    cache.set(1, second);
    expect(cache.get(1)).toBe(second);
  });

  it('isole les simulations par édition', () => {
    const resultA = makeResult('sim-a', 1);
    const resultB = makeResult('sim-b', 2);
    cache.set(1, resultA);
    cache.set(2, resultB);
    expect(cache.get(1)).toBe(resultA);
    expect(cache.get(2)).toBe(resultB);
  });

  describe('getById', () => {
    it("retourne la simulation si l'id correspond au slot courant", () => {
      const result = makeResult('sim-1', 1);
      cache.set(1, result);
      expect(cache.getById(1, 'sim-1')).toBe(result);
    });

    it("retourne null si l'id ne correspond plus (simulation remplacée entre-temps)", () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.set(1, makeResult('sim-2', 1));
      expect(cache.getById(1, 'sim-1')).toBeNull();
    });

    it('retourne null si aucune simulation en cache', () => {
      expect(cache.getById(1, 'sim-1')).toBeNull();
    });
  });

  describe('clear', () => {
    it('supprime la simulation en cache pour une édition', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.clear(1);
      expect(cache.get(1)).toBeNull();
    });

    it('supprime aussi le contexte de vérification', () => {
      cache.set(1, makeResult('sim-1', 1), makeContexte());
      cache.clear(1);
      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
    });
  });

  // Spec planning-violations-1 (A2 à A4) : contexte de vérification conservé
  // à côté de la simulation.
  describe('getContexteVerification', () => {
    it('relit le contexte enregistré avec la simulation', () => {
      const contexte = makeContexte();
      cache.set(1, makeResult('sim-1', 1), contexte);

      const relu = cache.getContexteVerification(1, 'sim-1');

      expect(relu).toEqual(contexte);
      expect(relu!.jours).toBe(contexte.jours);
      expect(relu!.delaiMinActivite).toBe(contexte.delaiMinActivite);
    });

    it("retourne null si l'id ne correspond pas à la simulation courante", () => {
      cache.set(1, makeResult('sim-1', 1), makeContexte());
      expect(cache.getContexteVerification(1, 'autre')).toBeNull();
    });

    it('retourne null quand la simulation a été remplacée : le contexte est remplacé avec elle', () => {
      cache.set(1, makeResult('sim-1', 1), makeContexte({ nbPatinoires: 1 }));
      cache.set(1, makeResult('sim-2', 1), makeContexte({ nbPatinoires: 4 }));

      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
      expect(cache.getContexteVerification(1, 'sim-2')!.nbPatinoires).toBe(4);
    });

    it('retourne null si la simulation a été mise en cache sans contexte', () => {
      cache.set(1, makeResult('sim-1', 1));
      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
    });

    it('retourne null si aucune simulation en cache', () => {
      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
    });

    it('isole les contextes par édition', () => {
      cache.set(1, makeResult('sim-1', 1), makeContexte({ nbPatinoires: 1 }));
      cache.set(2, makeResult('sim-1', 2), makeContexte({ nbPatinoires: 2 }));

      expect(cache.getContexteVerification(1, 'sim-1')!.nbPatinoires).toBe(1);
      expect(cache.getContexteVerification(2, 'sim-1')!.nbPatinoires).toBe(2);
    });

    it("copie défensive : modifier le Set d'origine après set() n'affecte pas le contexte stocké", () => {
      const groupesPoule = new Set([12]);
      cache.set(1, makeResult('sim-1', 1), makeContexte({ groupesPoule }));

      groupesPoule.add(99);

      const relu = cache.getContexteVerification(1, 'sim-1')!;
      expect(relu.groupesPoule).not.toBe(groupesPoule);
      expect([...relu.groupesPoule!]).toEqual([12]);
    });

    it('accepte un contexte sans groupesPoule (champ facultatif)', () => {
      cache.set(1, makeResult('sim-1', 1), {
        jours: [],
        delaiMinActivite: null,
        nbPatinoires: 3,
      });

      const relu = cache.getContexteVerification(1, 'sim-1')!;
      expect(relu).toEqual({
        jours: [],
        delaiMinActivite: null,
        nbPatinoires: 3,
      });
      expect('groupesPoule' in relu).toBe(false);
      expect('nomsGroupes' in relu).toBe(false);
    });

    it("copie défensive de nomsGroupes (planning-violations-2, M7) : modifier la Map d'origine n'affecte pas le contexte", () => {
      const nomsGroupes = new Map([[12, 'Poule A']]);
      cache.set(1, makeResult('sim-1', 1), makeContexte({ nomsGroupes }));

      nomsGroupes.set(12, 'Renommée');
      nomsGroupes.set(99, 'Ajoutée');

      const relu = cache.getContexteVerification(1, 'sim-1')!;
      expect(relu.nomsGroupes).not.toBe(nomsGroupes);
      expect([...relu.nomsGroupes!]).toEqual([[12, 'Poule A']]);
    });

    it("le contexte n'est jamais exposé par get() / getById() (pas dans la réponse HTTP)", () => {
      const result = makeResult('sim-1', 1);
      cache.set(1, result, makeContexte());

      expect(cache.get(1)).toBe(result);
      expect(cache.getById(1, 'sim-1')).toBe(result);
      expect(JSON.stringify(cache.get(1))).not.toContain('groupesPoule');
    });
  });

  // Spec planning-violations-4 (J3) : annulation d'un pas.
  describe('ajustements et annulation', () => {
    it('après une nouvelle simulation : rien à annuler', () => {
      cache.set(1, makeResult('sim-1', 1));
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
      expect(cache.annulerAjustement(1, 'sim-1')).toBeNull();
      expect(cache.get(1)!.id).toBe('sim-1');
    });

    it('enregistrerAjustement remplace la courante et mémorise la précédente', () => {
      const avant = makeResult('sim-1', 1);
      const apres = makeResult('sim-1', 1);
      cache.set(1, avant);

      cache.enregistrerAjustement(1, apres);

      expect(cache.get(1)).toBe(apres);
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
    });

    it('annulerAjustement restaure exactement la précédente, une seule fois', () => {
      const avant = makeResult('sim-1', 1);
      cache.set(1, avant);
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));

      expect(cache.annulerAjustement(1, 'sim-1')).toBe(avant);
      expect(cache.get(1)).toBe(avant);
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
      expect(cache.annulerAjustement(1, 'sim-1')).toBeNull();
      expect(cache.get(1)).toBe(avant);
    });

    it('un seul niveau : un second ajustement remplace l’état mémorisé', () => {
      const v0 = makeResult('sim-1', 1);
      const v1 = makeResult('sim-1', 1);
      const v2 = makeResult('sim-1', 1);
      cache.set(1, v0);
      cache.enregistrerAjustement(1, v1);
      cache.enregistrerAjustement(1, v2);

      expect(cache.annulerAjustement(1, 'sim-1')).toBe(v1);
      expect(cache.annulerAjustement(1, 'sim-1')).toBeNull();
      expect(cache.get(1)).toBe(v1);
    });

    it('une nouvelle simulation efface l’état mémorisé', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));
      cache.set(1, makeResult('sim-2', 1));

      expect(cache.peutAnnuler(1, 'sim-2')).toBe(false);
      expect(cache.annulerAjustement(1, 'sim-2')).toBeNull();
    });

    it('id différent de la simulation courante : ni annulable ni annulée', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));

      expect(cache.peutAnnuler(1, 'autre')).toBe(false);
      expect(cache.annulerAjustement(1, 'autre')).toBeNull();
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
    });

    it('aucune simulation en cache : rien à annuler', () => {
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
      expect(cache.annulerAjustement(1, 'sim-1')).toBeNull();
    });

    it('enregistrerAjustement sans simulation courante : aucun état précédent', () => {
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));
      expect(cache.get(1)!.id).toBe('sim-1');
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
    });

    it('le contexte est restauré avec la simulation précédente', () => {
      cache.set(1, makeResult('sim-1', 1), makeContexte({ nbPatinoires: 2 }));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1), makeContexte({ nbPatinoires: 5 }));
      expect(cache.getContexteVerification(1, 'sim-1')!.nbPatinoires).toBe(5);

      cache.annulerAjustement(1, 'sim-1');

      expect(cache.getContexteVerification(1, 'sim-1')!.nbPatinoires).toBe(2);
    });

    it('ajustement sans contexte (repli minimal) : contexte null, comme set()', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));
      expect(cache.getContexteVerification(1, 'sim-1')).toBeNull();
    });

    it('clear (confirmation) efface aussi l’état mémorisé', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));
      cache.clear(1);
      expect(cache.peutAnnuler(1, 'sim-1')).toBe(false);
      expect(cache.annulerAjustement(1, 'sim-1')).toBeNull();
    });

    it('isole les états mémorisés par édition', () => {
      cache.set(1, makeResult('sim-1', 1));
      cache.set(2, makeResult('sim-1', 2));
      cache.enregistrerAjustement(1, makeResult('sim-1', 1));

      expect(cache.peutAnnuler(1, 'sim-1')).toBe(true);
      expect(cache.peutAnnuler(2, 'sim-1')).toBe(false);
    });
  });
});

function makeContexte(
  overrides: Partial<ContexteVerification> = {},
): ContexteVerification {
  return {
    jours: [makeJour()],
    delaiMinActivite: { '1': { match: 45 } },
    nbPatinoires: 2,
    delaiClotureClassementMin: 30,
    groupesPoule: new Set([12]),
    ...overrides,
  };
}
