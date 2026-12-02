import { PrismaMatchLiveRepository } from './prisma-match-live.repository';
import { MatchLive } from '../../domain/entities/match-live.entity';

const T = new Date('2027-05-22T08:00:00.000Z');
const row = (numMatch: number, etat: string) => ({
  numMatch,
  etat,
  tempsEcouleSecondes: 120,
  chronoEnCours: false,
  chronoDerniereMajAt: null,
  score1Cache: 1,
  score2Cache: 0,
  createdAt: T,
  updatedAt: T,
});

describe('PrismaMatchLiveRepository.findAll', () => {
  it('renvoie tous les états live sous forme d’entités', async () => {
    const prisma = { matchLive: { findMany: jest.fn().mockResolvedValue([row(29, 'EN_COURS'), row(30, 'TERMINE')]) } };
    const repo = new PrismaMatchLiveRepository(prisma as any);

    const lives = await repo.findAll();

    expect(prisma.matchLive.findMany).toHaveBeenCalledWith();
    expect(lives).toHaveLength(2);
    expect(lives[0]).toBeInstanceOf(MatchLive);
    expect(lives.map((l) => [l.numMatch, l.etat, l.score1Cache])).toEqual([
      [29, 'EN_COURS', 1],
      [30, 'TERMINE', 1],
    ]);
  });

  it('aucune ligne : tableau vide', async () => {
    const repo = new PrismaMatchLiveRepository({ matchLive: { findMany: jest.fn().mockResolvedValue([]) } } as any);

    await expect(repo.findAll()).resolves.toEqual([]);
  });
});
