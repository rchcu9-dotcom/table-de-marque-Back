import { TaCacheInvalidatorAdapter } from './ta-cache-invalidator.adapter';

describe('TaCacheInvalidatorAdapter (B10)', () => {
  it('invalide l’instantané puis relance le préchauffage', async () => {
    const snapshots = { invalider: jest.fn().mockResolvedValue(undefined) };
    const warmup = { rechauffer: jest.fn().mockResolvedValue(undefined) };
    await new TaCacheInvalidatorAdapter(
      snapshots as any,
      warmup as any,
    ).invaliderTout();
    expect(snapshots.invalider).toHaveBeenCalled();
    expect(warmup.rechauffer).toHaveBeenCalled();
  });

  it('un échec du préchauffage n’échoue pas l’invalidation', async () => {
    const snapshots = { invalider: jest.fn().mockResolvedValue(undefined) };
    const warmup = {
      rechauffer: jest.fn().mockRejectedValue(new Error('DB down')),
    };
    await expect(
      new TaCacheInvalidatorAdapter(
        snapshots as any,
        warmup as any,
      ).invaliderTout(),
    ).resolves.toBeUndefined();
    await new Promise((r) => setImmediate(r));
  });
});
