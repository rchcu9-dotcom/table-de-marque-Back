import { Match } from '@/domain/match/entities/match.entity';
import { MatchRepository } from '@/domain/match/repositories/match.repository';
import { MatchCacheService } from '@/infrastructure/persistence/match-cache.service';
import { MatchLiveRefreshListener } from './match-live-refresh.listener';
import {
  MatchLiveStreamEvent,
  MatchStreamService,
} from './match-stream.service';

const evenement: MatchLiveStreamEvent = {
  type: 'match-live',
  numMatch: 4,
  etat: 'EN_COURS',
  tempsEcouleSecondes: 0,
  chronoEnCours: true,
  chronoDerniereMajAt: null,
  score1: 0,
  score2: 0,
  timestamp: 1,
};
const match = (status: Match['status']) =>
  new Match('4', new Date('2027-05-29T08:21:00Z'), 'Le Mans', 'Meyrin', status);
const laisserPasser = () => new Promise((r) => setImmediate(r));

describe('MatchLiveRefreshListener', () => {
  const monter = () => {
    const findAll = jest.fn().mockResolvedValue([match('planned')]);
    const stream = new MatchStreamService();
    const cache = new MatchCacheService(
      { findAll } as unknown as MatchRepository,
      stream,
    );
    const listener = new MatchLiveRefreshListener(stream, cache);
    listener.onModuleInit();
    return { findAll, stream, cache, listener };
  };

  it('match-live : relit la liste et diffuse le nouveau statut', async () => {
    const { findAll, stream, cache } = monter();
    await cache.refresh(true);
    const recus: { type: string; matches?: Match[] }[] = [];
    stream.observe().subscribe((e) => recus.push(e));

    findAll.mockResolvedValue([match('ongoing')]);
    stream.emit(evenement);
    await laisserPasser();

    expect((await cache.findAll())[0].status).toBe('ongoing');
    expect(recus.map((e) => e.type)).toEqual(['match-live', 'matches']);
    expect(recus[1].matches?.[0].status).toBe('ongoing');
  });

  it('écriture pendant une lecture déjà lancée : une seconde lecture suit', async () => {
    const { findAll, stream, cache } = monter();
    let finir!: (m: Match[]) => void;
    findAll
      .mockReturnValueOnce(new Promise<Match[]>((r) => (finir = r)))
      .mockResolvedValue([match('ongoing')]);
    const premiere = cache.refresh();

    stream.emit(evenement);
    stream.emit(evenement); // rafale : regroupée
    finir([match('planned')]);
    await premiere;
    await laisserPasser();

    expect(findAll).toHaveBeenCalledTimes(2);
    expect((await cache.findAll())[0].status).toBe('ongoing');
  });

  it('ignore les événements matches (pas de boucle) et la préparation', async () => {
    const { findAll, stream } = monter();
    stream.emit({
      type: 'matches',
      diff: { changed: true, added: [], updated: [], removed: [] },
      matches: [],
      timestamp: 1,
    });
    stream.emit({
      type: 'match-preparation',
      numMatch: 4,
      equipe1: { connue: true, appeleeAt: null },
      equipe2: { connue: true, appeleeAt: null },
      feuillesVerifiees: false,
      arbitresPresents: false,
      complete: false,
      updatedAt: null,
      timestamp: 1,
    });
    await laisserPasser();
    expect(findAll).not.toHaveBeenCalled();
  });

  it('une lecture en échec ne bloque pas les suivantes', async () => {
    const { findAll, stream, cache } = monter();
    findAll.mockRejectedValueOnce(new Error('base indisponible'));
    stream.emit(evenement);
    await laisserPasser();
    findAll.mockResolvedValue([match('ongoing')]);
    stream.emit(evenement);
    await laisserPasser();
    expect((await cache.findAll())[0].status).toBe('ongoing');
  });

  it("n'écoute plus après l'arrêt du module", async () => {
    const { findAll, stream, listener } = monter();
    listener.onModuleDestroy();
    stream.emit(evenement);
    await laisserPasser();
    expect(findAll).not.toHaveBeenCalled();
  });
});
