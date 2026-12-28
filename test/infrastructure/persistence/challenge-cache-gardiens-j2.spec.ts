import { ChallengeCacheService } from '@/infrastructure/persistence/challenge-cache.service';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — SSE (Arch A5, critère 3).
function monter() {
  const uc = (valeur: unknown) => ({ execute: jest.fn().mockResolvedValue(valeur) });
  const gardiens = uc({ slots: { DF1: [] }, winnerId: null });
  const mitraillette = uc({ penaliteButS: 5, classement: [{ id: '1', buts: 2, resultatMs: 10_000 }] });
  const stream = { emit: jest.fn() };
  const Ctor = ChallengeCacheService as unknown as new (...a: unknown[]) => ChallengeCacheService;
  const service = new Ctor(
    uc({ jour1: [], jour3: [], autres: [] }), uc([]), uc([]), uc([]), uc({ slots: {}, winnerId: null }), uc([]), gardiens, mitraillette, stream,
  );
  return { service, gardiens, mitraillette, stream };
}

describe('ChallengeCacheService : gardiens du J2', () => {
  it('l’instantané porte les finales gardiens et la mitraillette', async () => {
    const s = await monter().service.getSnapshot();
    expect(s.gardienFinales.slots).toEqual({ DF1: [] });
    expect(s.mitraillette.classement).toHaveLength(1);
  });

  it.each([
    ['une demie de gardiens validée', 'gardiens', { slots: { DF1: [{ id: '9', place: 1 }] }, winnerId: null }],
    ['la pénalité passée de 5 à 4 s', 'mitraillette', { penaliteButS: 4, classement: [{ id: '1', buts: 2, resultatMs: 8_000 }] }],
  ] as const)('%s émet un événement SSE, une relecture identique non', async (_nom, cible, valeur) => {
    const m = monter();
    await m.service.refresh(true);
    m.stream.emit.mockClear();
    expect((await m.service.refresh()).changed).toBe(false);
    expect(m.stream.emit).not.toHaveBeenCalled();
    m[cible].execute.mockResolvedValue(valeur);
    expect((await m.service.refresh()).changed).toBe(true);
    expect(m.stream.emit).toHaveBeenCalledTimes(1);
  });
});
