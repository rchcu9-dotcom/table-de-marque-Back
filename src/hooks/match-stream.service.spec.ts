import { firstValueFrom } from 'rxjs';
import { take, toArray } from 'rxjs/operators';
import { MatchStreamService } from './match-stream.service';

const matchesEvent = {
  type: 'matches' as const,
  diff: { changed: true, added: ['1'], updated: [], removed: [] },
  matches: [{ id: '1' }],
  timestamp: 1,
};

const preparationEvent = {
  type: 'match-preparation' as const,
  numMatch: 29,
  equipe1: { connue: true, appeleeAt: '2026-11-21T09:30:00.000Z' },
  equipe2: { connue: true, appeleeAt: null },
  feuillesVerifiees: false,
  arbitresPresents: false,
  complete: false,
  updatedAt: '2026-11-21T09:30:00.000Z',
  timestamp: 2,
};

describe('MatchStreamService', () => {
  it('rejoue le dernier événement aux nouveaux abonnés (replayLast)', async () => {
    const service = new MatchStreamService();
    service.emit(matchesEvent);

    const first = await firstValueFrom(
      service.observe({ replayLast: true, completeAfterFirst: true }),
    );

    expect(first).toBe(matchesEvent);
  });

  it('un événement retain:false n’écrase pas le dernier événement rejoué', async () => {
    const service = new MatchStreamService();
    service.emit(matchesEvent);
    service.emit(preparationEvent, { retain: false });

    const first = await firstValueFrom(
      service.observe({ replayLast: true, completeAfterFirst: true }),
    );

    expect(first).toBe(matchesEvent);
  });

  it('un événement retain:false est quand même diffusé aux abonnés en cours', async () => {
    const service = new MatchStreamService();
    const recus = firstValueFrom(service.observe().pipe(take(2), toArray()));

    service.emit(preparationEvent, { retain: false });
    service.emit(matchesEvent);

    expect(await recus).toEqual([preparationEvent, matchesEvent]);
  });

  it('par défaut (sans option), l’événement est retenu pour le rejeu', async () => {
    const service = new MatchStreamService();
    service.emit(matchesEvent);
    service.emit(preparationEvent);

    const first = await firstValueFrom(
      service.observe({ replayLast: true, completeAfterFirst: true }),
    );

    expect(first).toBe(preparationEvent);
  });

  it('sans événement retenu, rien n’est rejoué', async () => {
    const service = new MatchStreamService();
    service.emit(preparationEvent, { retain: false });

    const recus = firstValueFrom(
      service.observe({ replayLast: true }).pipe(take(1), toArray()),
    );
    service.emit(matchesEvent);

    expect(await recus).toEqual([matchesEvent]);
  });
});
