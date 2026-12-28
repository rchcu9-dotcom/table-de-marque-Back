import { NotifierChallengeService } from './notifier-challenge.service';
import type { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';

describe('NotifierChallengeService', () => {
  it('force le recalcul du snapshot challenge (qui émet le SSE)', () => {
    const cache = { refresh: jest.fn().mockResolvedValue({}) };
    new NotifierChallengeService(
      cache as unknown as ChallengeCacheService,
    ).notifier();
    expect(cache.refresh).toHaveBeenCalledWith(true);
  });

  it('un échec du recalcul n’est pas propagé (la saisie reste écrite)', async () => {
    const cache = { refresh: jest.fn().mockRejectedValue(new Error('db')) };
    const service = new NotifierChallengeService(
      cache as unknown as ChallengeCacheService,
    );
    expect(() => service.notifier()).not.toThrow();
    await new Promise((r) => setImmediate(r));
  });
});
