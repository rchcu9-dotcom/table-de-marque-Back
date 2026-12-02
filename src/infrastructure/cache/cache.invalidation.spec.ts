import { CacheStore } from './cache.store';
import { CacheSnapshotService } from './cache.snapshot.service';
import { CacheWarmupService } from './cache.module';

/** Invalidation du cache public après une bascule de saison (B10). */
describe('Cache — invalidation (bascule de saison)', () => {
  const ENV = process.env.CACHE_SNAPSHOT_KEY;
  afterEach(() => {
    process.env.CACHE_SNAPSHOT_KEY = ENV;
    jest.useRealTimers();
  });

  it('CacheStore.clear vide toutes les entrées', () => {
    const store = new CacheStore();
    store.set('matches', [1]);
    store.set('equipes', [2]);
    store.clear();
    expect([...store.entries()]).toEqual([]);
    expect(store.get('matches')).toBeNull();
  });

  it('CacheSnapshotService.invalider : mémoire vidée, ligne de la clé courante supprimée, persistance annulée', async () => {
    jest.useFakeTimers();
    process.env.CACHE_SNAPSHOT_KEY = 'staging';
    const store = new CacheStore();
    const prisma = {
      taCacheSnapshot: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const service = new CacheSnapshotService(store, prisma as any);
    service.setEntry('matches', [1]); // programme une persistance différée
    await service.invalider();
    expect(store.get('matches')).toBeNull();
    expect(prisma.taCacheSnapshot.deleteMany).toHaveBeenCalledWith({
      where: { snapshotKey: 'staging' },
    });
    jest.runOnlyPendingTimers();
    expect(prisma.taCacheSnapshot.upsert).not.toHaveBeenCalled();
  });

  it('CacheWarmupService.rechauffer relance le préchauffage, même désactivé', async () => {
    const cache = {
      staleWhileRevalidate: jest.fn(
        async (_k: string, f: () => Promise<unknown>) => f(),
      ),
      setEntry: jest.fn(),
    };
    const matchRepo = { findAll: jest.fn().mockResolvedValue([]) };
    const equipeRepo = {
      findAllEquipes: jest.fn().mockResolvedValue([]),
      findClassementByPoule: jest.fn(),
    };
    const mealRepo = { findMeals: jest.fn().mockResolvedValue([]) };
    const warmup = new CacheWarmupService(
      cache as any,
      matchRepo as any,
      equipeRepo as any,
      mealRepo as any,
    );
    await warmup.rechauffer();
    expect(matchRepo.findAll).toHaveBeenCalled();
    expect(equipeRepo.findAllEquipes).toHaveBeenCalled();
    expect(cache.setEntry).toHaveBeenCalledWith('meals', expect.anything());
  });
});
