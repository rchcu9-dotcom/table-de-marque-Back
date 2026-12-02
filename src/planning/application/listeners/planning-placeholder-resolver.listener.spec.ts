import { Subject } from 'rxjs';
import { PlanningPlaceholderResolverListener } from './planning-placeholder-resolver.listener';

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function liveEvent(numMatch: number, etat: string) {
  return { type: 'match-live', numMatch, etat, score1: 3, score2: 1, timestamp: Date.now() };
}

function makeListener() {
  const events$ = new Subject<any>();
  const matchStream = { observe: jest.fn().mockReturnValue(events$.asObservable()) };
  const resolver = {
    resoudreApresResultat: jest.fn().mockResolvedValue([]),
    resoudreParConfrontation: jest.fn().mockResolvedValue([]),
    resoudrePoule: jest.fn().mockResolvedValue([]),
  };
  const editionResolver = {
    getEditionActive: jest.fn().mockResolvedValue({ id: 1 }),
  };

  const listener = new PlanningPlaceholderResolverListener(
    matchStream as any,
    resolver as any,
    editionResolver as any,
  );

  return { listener, events$, matchStream, resolver, editionResolver };
}

/**
 * Critère 5 (spec tdm-validation-resultat-et-impact) : le déclencheur est la
 * VALIDATION du résultat (match-live VALIDE), plus la fin du match (TERMINE).
 */
describe('PlanningPlaceholderResolverListener', () => {
  it('souscrit au flux MatchStreamService au démarrage du module', () => {
    const { listener, matchStream } = makeListener();

    listener.onModuleInit();

    expect(matchStream.observe).toHaveBeenCalledTimes(1);
  });

  it("ignore les événements qui ne sont pas de type match-live", async () => {
    const { listener, events$, resolver } = makeListener();
    listener.onModuleInit();

    events$.next({ type: 'matches', diff: {}, matches: [], timestamp: Date.now() });
    events$.next({ type: 'resultat-match', numMatch: 5, action: 'VALIDER', pouleCode: 'A', matchsModifies: [], timestamp: 1 });
    await flushPromises();

    expect(resolver.resoudreApresResultat).not.toHaveBeenCalled();
  });

  it.each(['EN_COURS', 'EN_PAUSE', 'ANNONCE', 'TERMINE'])(
    "ignore un match-live %s (TERMINE ne déclenche plus rien)",
    async (etat) => {
      const { listener, events$, resolver, editionResolver } = makeListener();
      listener.onModuleInit();

      events$.next(liveEvent(5, etat));
      await flushPromises();

      expect(resolver.resoudreApresResultat).not.toHaveBeenCalled();
      expect(resolver.resoudreParConfrontation).not.toHaveBeenCalled();
      expect(editionResolver.getEditionActive).not.toHaveBeenCalled();
    },
  );

  it("délègue à resoudreApresResultat (édition active) quand un match passe VALIDE", async () => {
    const { listener, events$, resolver } = makeListener();
    listener.onModuleInit();

    events$.next(liveEvent(5, 'VALIDE'));
    await flushPromises();

    expect(resolver.resoudreApresResultat).toHaveBeenCalledWith(5, 1);
  });

  it('ne fait rien de plus que le resolver (rattrapage idempotent, même si tout est déjà résolu)', async () => {
    const { listener, events$, resolver } = makeListener();
    resolver.resoudreApresResultat.mockResolvedValue([
      { slot: { id: 1 }, ambigu: false, equipeId: 10, equipeNom: 'Aigles', nouveau: false },
    ]);
    listener.onModuleInit();

    events$.next(liveEvent(5, 'VALIDE'));
    await flushPromises();

    expect(resolver.resoudreApresResultat).toHaveBeenCalledTimes(1);
    expect(resolver.resoudrePoule).not.toHaveBeenCalled();
  });

  it("n'interrompt pas l'abonnement si le traitement d'un événement échoue", async () => {
    const { listener, events$, resolver } = makeListener();
    resolver.resoudreApresResultat
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue([]);
    listener.onModuleInit();

    events$.next(liveEvent(5, 'VALIDE'));
    await flushPromises();
    events$.next(liveEvent(6, 'VALIDE'));
    await flushPromises();

    expect(resolver.resoudreApresResultat).toHaveBeenCalledWith(5, 1);
    expect(resolver.resoudreApresResultat).toHaveBeenCalledWith(6, 1);
  });

  it("n'interrompt pas l'abonnement si l'édition active est introuvable", async () => {
    const { listener, events$, resolver, editionResolver } = makeListener();
    editionResolver.getEditionActive
      .mockRejectedValueOnce(new Error('aucune édition'))
      .mockResolvedValue({ id: 2 });
    listener.onModuleInit();

    events$.next(liveEvent(5, 'VALIDE'));
    await flushPromises();
    events$.next(liveEvent(6, 'VALIDE'));
    await flushPromises();

    expect(resolver.resoudreApresResultat).toHaveBeenCalledTimes(1);
    expect(resolver.resoudreApresResultat).toHaveBeenCalledWith(6, 2);
  });
});
