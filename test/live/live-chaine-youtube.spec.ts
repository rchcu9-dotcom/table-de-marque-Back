import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { LiveDetectionService } from '@/infrastructure/http/live/live-detection.service';
import { LiveCacheService } from '@/infrastructure/http/live/live-cache.service';
import type { LiveDetectionResult } from '@/infrastructure/http/live/live.types';

/**
 * Spec ux-etats-vides-et-microcopie — R4 (Arch D4) : plus de chaîne YouTube par défaut.
 * Sans YOUTUBE_CHANNEL_HANDLE ni YOUTUBE_CHANNEL_ID : channelUrl null, détection court-circuitée.
 */
describe('Live — chaîne YouTube configurée (R4)', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    delete process.env.YOUTUBE_CHANNEL_HANDLE;
    delete process.env.YOUTUBE_CHANNEL_ID;
    process.env.YOUTUBE_API_KEY = 'test-api-key';
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('LiveDetectionService.getChannelUrl', () => {
    it('sans variable : null (aucun handle par défaut)', () => {
      expect(new LiveDetectionService().getChannelUrl()).toBeNull();
    });

    it('variables vides ou blanches : null', () => {
      process.env.YOUTUBE_CHANNEL_HANDLE = '   ';
      process.env.YOUTUBE_CHANNEL_ID = '';
      expect(new LiveDetectionService().getChannelUrl()).toBeNull();
    });

    it('handle avec @ : URL @handle', () => {
      process.env.YOUTUBE_CHANNEL_HANDLE = '@rchc-officiel';
      expect(new LiveDetectionService().getChannelUrl()).toBe(
        'https://www.youtube.com/@rchc-officiel',
      );
    });

    it('handle sans @ : préfixé', () => {
      process.env.YOUTUBE_CHANNEL_HANDLE = 'rchc-officiel';
      expect(new LiveDetectionService().getChannelUrl()).toBe(
        'https://www.youtube.com/@rchc-officiel',
      );
    });

    it('seulement un ID : URL /channel/…', () => {
      process.env.YOUTUBE_CHANNEL_ID = 'UC123';
      expect(new LiveDetectionService().getChannelUrl()).toBe(
        'https://www.youtube.com/channel/UC123',
      );
    });

    it('handle prioritaire sur l’ID pour le lien public', () => {
      process.env.YOUTUBE_CHANNEL_HANDLE = '@rchc';
      process.env.YOUTUBE_CHANNEL_ID = 'UC123';
      expect(new LiveDetectionService().getChannelUrl()).toBe(
        'https://www.youtube.com/@rchc',
      );
    });
  });

  describe('LiveDetectionService.detectLive sans chaîne', () => {
    it('pas de live, sourceState ok, aucun appel réseau', async () => {
      const fetchMock = jest.fn();
      global.fetch = fetchMock as unknown as typeof fetch;

      const result = await new LiveDetectionService().detectLive();

      expect(result).toEqual({
        isLive: false,
        liveVideoId: null,
        sourceState: 'ok',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('avec une chaîne configurée, la détection interroge bien YouTube', async () => {
      process.env.YOUTUBE_CHANNEL_HANDLE = '@rchc';
      const fetchMock = jest.fn(
        async () => new Response('<html></html>', { status: 200 }),
      );
      global.fetch = fetchMock as unknown as typeof fetch;

      await new LiveDetectionService().detectLive();

      expect(fetchMock).toHaveBeenCalled();
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
        'youtube.com/@rchc/live',
      );
    });
  });

  describe('LiveCacheService — channelUrl dans /live/status', () => {
    const createService = (channelUrl: string | null) => {
      const detectionService = {
        detectLive: jest.fn<Promise<LiveDetectionResult>, []>(async () => ({
          isLive: false,
          liveVideoId: null,
          sourceState: 'ok' as const,
        })),
        getChannelUrl: jest.fn(() => channelUrl),
      };
      return new LiveCacheService(detectionService as never, {
        emit: jest.fn(),
      } as never);
    };

    it('sans chaîne : channelUrl null, mode fallback', async () => {
      const status = await createService(null).refresh(true);
      expect(status.channelUrl).toBeNull();
      expect(status.isLive).toBe(false);
      expect(status.mode).toBe('fallback');
    });

    it('avec chaîne : channelUrl propagé', async () => {
      const status = await createService(
        'https://www.youtube.com/@rchc',
      ).refresh(true);
      expect(status.channelUrl).toBe('https://www.youtube.com/@rchc');
    });
  });

  it('aucun handle personnel codé en dur dans src/infrastructure/http/live', () => {
    const dir = join(__dirname, '../../src/infrastructure/http/live');
    const fichiers = readdirSync(dir).filter(
      (f) => statSync(join(dir, f)).isFile() && f.endsWith('.ts'),
    );
    expect(fichiers.length).toBeGreaterThan(0);
    for (const f of fichiers) {
      expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/titouankerogues/);
    }
  });
});
