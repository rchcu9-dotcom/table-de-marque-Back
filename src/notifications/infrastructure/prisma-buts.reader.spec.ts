import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { PENDANT } from '../__fixtures__/notifications.fixtures';
import { PrismaButsReader } from './prisma-buts.reader';

const MATCH = {
  equipe1: 'Rennes',
  equipe2: 'Brest',
  equipeId1: 11,
  equipeId2: 10,
};
const OUVERT = new Date('2027-05-22T09:00:00.000Z');

type Ligne = { numMatch: number; action: string; createdAt: Date };

function monter(
  p: {
    match?: object | null;
    live?: object | null;
    but?: object | null;
    suivant?: object | null;
    audit?: Ligne[];
  } = {},
) {
  const {
    match = MATCH,
    live = { createdAt: OUVERT, score1Cache: 2, score2Cache: 1 },
    but = { numMatch: 12, equipeId: 11 },
    suivant = null,
    audit = [],
  } = p;
  const butSuivant = jest.fn().mockResolvedValue(suivant);
  const prisma = {
    taMatch: { findUnique: jest.fn().mockResolvedValue(match) },
    matchLive: { findUnique: jest.fn().mockResolvedValue(live) },
    matchBut: {
      findUnique: jest.fn().mockResolvedValue(but),
      findFirst: butSuivant,
    },
    matchLiveAudit: {
      // Applique vraiment le filtre : c'est lui qui est testé.
      findFirst: jest.fn(
        ({
          where: w,
        }: {
          where: Omit<Ligne, 'createdAt'> & {
            createdAt: { gte: Date; lte: Date };
          };
        }) =>
          Promise.resolve(
            audit.find(
              (l) =>
                l.numMatch === w.numMatch &&
                l.action === w.action &&
                l.createdAt >= w.createdAt.gte &&
                l.createdAt <= w.createdAt.lte,
            ) ?? null,
          ),
      ),
    },
  };
  return {
    butSuivant,
    reader: new PrismaButsReader(prisma as unknown as PrismaService),
  };
}

describe('equipesAPrevenir', () => {
  const equipes = (p?: Parameters<typeof monter>[0]) =>
    monter(p).reader.equipesAPrevenir(12, PENDANT);
  const ligne = (p: Partial<Ligne> = {}): Ligne => ({
    numMatch: 12,
    action: 'VALIDER',
    createdAt: new Date(PENDANT.getTime() - 60_000),
    ...p,
  });

  it('les deux équipes du match', async () => {
    await expect(equipes()).resolves.toEqual([11, 10]);
  });

  it('une équipe pas encore connue est ignorée', async () => {
    await expect(
      equipes({ match: { ...MATCH, equipeId2: null } }),
    ).resolves.toEqual([11]);
  });

  it('résultat déjà validé, même rouvert depuis : personne (critère 11)', async () => {
    const audit = [ligne(), ligne({ action: 'ROUVRIR', createdAt: PENDANT })];
    await expect(equipes({ audit })).resolves.toEqual([]);
  });

  it.each([
    [
      'saison précédente',
      ligne({ createdAt: new Date('2026-05-23T10:00:00Z') }),
    ],
    [
      'postérieure au but',
      ligne({ createdAt: new Date(PENDANT.getTime() + 1) }),
    ],
    ['autre match', ligne({ numMatch: 13 })],
  ])('validation sans effet : %s', async (_cas, l) => {
    await expect(equipes({ audit: [l] })).resolves.toEqual([11, 10]);
  });

  it.each([{ match: null }, { live: null }])(
    'match absent (%j) : personne',
    async (p) => {
      await expect(equipes(p)).resolves.toEqual([]);
    },
  );
});

describe('lireBut', () => {
  const ENVOI = { activite: 87, taEquipeId: 11, editionId: 3 };

  it('équipe qui marque et adversaire, avec le score actuel', async () => {
    const { reader, butSuivant } = monter();
    const commun = {
      type: 'BUT',
      activite: 87,
      editionId: 3,
      numMatch: 12,
      equipe1: 'Rennes',
      score1: 2,
      score2: 1,
      equipe2: 'Brest',
      depasse: false,
    };
    await expect(reader.lireBut(ENVOI)).resolves.toEqual({
      ...commun,
      taEquipeId: 11,
      equipeNom: 'Rennes',
      adversaire: 'Brest',
      pourEquipeSuivie: true,
    });
    await expect(reader.lireBut({ ...ENVOI, taEquipeId: 10 })).resolves.toEqual(
      {
        ...commun,
        taEquipeId: 10,
        equipeNom: 'Brest',
        adversaire: 'Rennes',
        pourEquipeSuivie: false,
      },
    );
    expect(butSuivant).toHaveBeenCalledWith(
      expect.objectContaining({ where: { numMatch: 12, id: { gt: 87 } } }),
    );
  });

  it('un but plus récent existe : dépassé', async () => {
    const { reader } = monter({ suivant: { id: 88 } });
    await expect(reader.lireBut(ENVOI)).resolves.toMatchObject({
      depasse: true,
    });
  });

  it.each([
    ['but supprimé (critère 10)', { but: null }],
    ['match disparu', { match: null }],
    ['match remis à zéro', { live: null }],
    ['équipe qui ne joue plus ce match', { match: { ...MATCH, equipeId1: 9 } }],
  ])('null si %s', async (_cas, p) => {
    await expect(monter(p).reader.lireBut(ENVOI)).resolves.toBeNull();
  });
});
