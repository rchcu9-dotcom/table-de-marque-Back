import { Prisma } from '@prisma/client';
import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { Qualifie } from '@/domain/challenge/services/finales-vitesse';
import { CourseDejaEnregistreeError } from '../../domain/repositories/challenge-finales.repository';
import { PrismaChallengeFinalesRepository } from './prisma-challenge-finales.repository';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — écritures en une transaction (Arch A1, A3).
function monter() {
  const modele = () => ({
    findMany: jest.fn().mockResolvedValue([]),
    createMany: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn().mockResolvedValue(0),
  });
  const tx = {
    challengeFinaleTirage: modele(),
    challengeFinaleArrivee: modele(),
    challengeSaisie: modele(),
  };
  const prisma = {
    ...tx,
    taJoueur: modele(),
    taEquipe: modele(),
    $queryRaw: jest.fn(),
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return {
    prisma,
    tx,
    repo: new PrismaChallengeFinalesRepository(
      prisma as unknown as PrismaService,
    ),
  };
}
const joueur = (id: number, p: object = {}) => ({
  id,
  equipeId: 10,
  numero: id,
  position: 'ATT',
  nom: `N${id}`,
  prenom: `P${id}`,
  timeVitesse: 12_000,
  ...p,
});
const qualifie: Qualifie = {
  taJoueurId: 1,
  taEquipeId: 10,
  numero: 1,
  prenom: 'P',
  nom: 'N',
  tempsJ1Ms: 12_000,
  rangJ1: 1,
  quart: 1,
};
const cmd = {
  editionId: 3,
  discipline: 'vitesse_joueurs',
  tour: 'QF' as const,
  numero: 1,
  saisiPar: 5,
  arrivees: [
    { taJoueurId: 1, taEquipeId: 10, couloir: 1, place: 1, abandon: false },
    { taJoueurId: 2, taEquipeId: 11, couloir: 2, place: null, abandon: true },
  ],
};

describe('PrismaChallengeFinalesRepository : lectures', () => {
  it('finalesDisponibles : il faut les 2 tables ; seul « vrai » est mémorisé', async () => {
    const { prisma, repo } = monter();
    prisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ n: 1n }])
      .mockResolvedValueOnce([{ n: 2n }]);
    expect([
      await repo.finalesDisponibles(),
      await repo.finalesDisponibles(),
      await repo.finalesDisponibles(),
      await repo.finalesDisponibles(),
    ]).toEqual([false, false, true, true]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('candidats : joueurs de champ dont la vitesse est saisie', async () => {
    const { prisma, repo } = monter();
    prisma.taJoueur.findMany.mockResolvedValue([
      joueur(1),
      joueur(2, { position: 'G' }),
      joueur(3, { timeVitesse: 0 }),
    ]);
    expect(await repo.lireCandidatsJ1()).toEqual([
      {
        taJoueurId: 1,
        taEquipeId: 10,
        numero: 1,
        prenom: 'P1',
        nom: 'N1',
        tempsJ1Ms: 12_000,
      },
    ]);
  });

  it('équipes : id et nom', async () => {
    const { prisma, repo } = monter();
    prisma.taEquipe.findMany.mockResolvedValue([{ id: 10, equipe: 'Rennes' }]);
    expect(await repo.lireEquipes()).toEqual([
      { taEquipeId: 10, nom: 'Rennes' },
    ]);
  });

  it('tirage : vide sans ligne ; sinon trié par rang, joueur disparu nommé « Joueur n »', async () => {
    const { prisma, repo } = monter();
    expect(await repo.lireTirage(3, 'vitesse_joueurs')).toEqual({
      qualifies: [],
      figeLe: null,
    });
    expect(prisma.taJoueur.findMany).not.toHaveBeenCalled();
    const figeLe = new Date('2027-05-23T08:00:00Z');
    const ligne = (taJoueurId: number, rangJ1: number) => ({
      taJoueurId,
      taEquipeId: 10,
      rangJ1,
      tempsJ1Ms: 11_000,
      courseInitiale: rangJ1,
      figeLe,
    });
    prisma.challengeFinaleTirage.findMany.mockResolvedValue([
      ligne(2, 2),
      ligne(1, 1),
    ]);
    prisma.taJoueur.findMany.mockResolvedValue([joueur(1)]);
    const t = await repo.lireTirage(3, 'vitesse_joueurs');
    expect(t.figeLe).toBe(figeLe);
    // Le temps figé prime sur celui de ta_joueurs.
    expect(t.qualifies.map((q) => [q.nom, q.quart, q.tempsJ1Ms])).toEqual([
      ['N1', 1, 11_000],
      ['Joueur 2', 2, 11_000],
    ]);
  });

  it('résultats : regroupés par course, tour inconnu ignoré', async () => {
    const { prisma, repo } = monter();
    const valideeLe = new Date(0);
    const l = (tour: string, numero: number, taJoueurId: number) => ({
      tour,
      numero,
      taJoueurId,
      place: 1,
      abandon: false,
      valideeLe,
    });
    prisma.challengeFinaleArrivee.findMany.mockResolvedValue([
      l('QF', 1, 1),
      l('QF', 2, 2),
      l('QF', 1, 3),
      l('XX', 1, 4),
    ]);
    const r = await repo.lireResultats(3, 'vitesse_joueurs');
    expect(
      r.map((c) => [c.tour, c.numero, c.arrivees.map((a) => a.taJoueurId)]),
    ).toEqual([
      ['QF', 1, [1, 3]],
      ['QF', 2, [2]],
    ]);
    expect(prisma.challengeFinaleArrivee.findMany).toHaveBeenCalledWith({
      where: { editionId: 3, discipline: 'vitesse_joueurs' },
    });
  });
});

describe('validerCourse', () => {
  it('une transaction : tirage figé, arrivées, puis une trace RESULTAT par coureur', async () => {
    const { prisma, tx, repo } = monter();
    await repo.validerCourse({ ...cmd, tirageAFiger: [qualifie] });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.challengeFinaleTirage.createMany).toHaveBeenCalledWith({
      data: [
        {
          editionId: 3,
          discipline: 'vitesse_joueurs',
          taJoueurId: 1,
          taEquipeId: 10,
          rangJ1: 1,
          tempsJ1Ms: 12_000,
          courseInitiale: 1,
          figePar: 5,
        },
      ],
      skipDuplicates: true,
    });
    const arrivees = tx.challengeFinaleArrivee.createMany.mock.calls[0][0];
    expect(arrivees.skipDuplicates).toBeUndefined(); // le conflit de clé doit remonter
    expect(arrivees.data[1]).toEqual({
      editionId: 3,
      discipline: 'vitesse_joueurs',
      tour: 'QF',
      numero: 1,
      taJoueurId: 2,
      couloir: 2,
      place: null,
      abandon: true,
      valideePar: 5,
    });
    const trace = tx.challengeSaisie.createMany.mock.calls[0][0].data;
    expect(trace).toHaveLength(2);
    expect(trace[1]).toMatchObject({
      editionId: 3,
      taJoueurId: 2,
      taEquipeId: 11,
      atelier: 'vitesse_finale',
      nature: 'RESULTAT',
      saisiPar: 5,
    });
    expect(JSON.parse(trace[1].detailsJson)).toEqual({
      tour: 'QF',
      numero: 1,
      couloir: 2,
      place: null,
      abandon: true,
    });
  });

  it('tirage déjà figé : non réécrit', async () => {
    const { tx, repo } = monter();
    await repo.validerCourse({ ...cmd, tirageAFiger: null });
    expect(tx.challengeFinaleTirage.createMany).not.toHaveBeenCalled();
  });

  it('clé en double (P2002) → CourseDejaEnregistreeError ; autre erreur propagée', async () => {
    const { tx, repo } = monter();
    tx.challengeFinaleArrivee.createMany.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      }),
    );
    await expect(
      repo.validerCourse({ ...cmd, tirageAFiger: null }),
    ).rejects.toBeInstanceOf(CourseDejaEnregistreeError);
    tx.challengeFinaleArrivee.createMany.mockRejectedValueOnce(new Error('db'));
    await expect(
      repo.validerCourse({ ...cmd, tirageAFiger: null }),
    ).rejects.toThrow('db');
  });
});

describe('rouvrirCourses', () => {
  const rouvrir = {
    editionId: 3,
    discipline: 'vitesse_joueurs',
    saisiPar: 6,
    cause: { tour: 'QF' as const, numero: 1 },
    courses: [
      { tour: 'QF' as const, numero: 1 },
      { tour: 'DF' as const, numero: 1 },
    ],
  };
  const trace = (id: number, detailsJson: string | null, p: object = {}) => ({
    id,
    taJoueurId: 1,
    taEquipeId: 10,
    nature: 'RESULTAT',
    annuleId: null,
    detailsJson,
    ...p,
  });

  it('annule les seules traces vivantes des courses effacées, supprime les arrivées, garde le tirage', async () => {
    const { tx, repo } = monter();
    tx.challengeFinaleArrivee.findMany.mockResolvedValue([{ taJoueurId: 1 }]);
    tx.challengeFinaleArrivee.count.mockResolvedValue(3);
    tx.challengeSaisie.findMany.mockResolvedValue([
      trace(1, '{"tour":"QF","numero":1}'), // déjà annulée par la 2
      trace(2, '{"cause":{}}', { nature: 'ANNULATION', annuleId: 1 }),
      trace(3, '{"tour":"QF","numero":1}'),
      trace(4, '{"tour":"DF","numero":1}'),
      trace(5, '{"tour":"QF","numero":2}'), // autre course
      trace(6, '{oups'),
      trace(7, null),
    ]);
    await repo.rouvrirCourses(rouvrir);
    const data = tx.challengeSaisie.createMany.mock.calls[0][0].data;
    expect(data.map((d: { annuleId: number }) => d.annuleId)).toEqual([3, 4]);
    expect(data[0]).toMatchObject({
      nature: 'ANNULATION',
      atelier: 'vitesse_finale',
      saisiPar: 6,
      detailsJson: '{"cause":{"tour":"QF","numero":1}}',
    });
    expect(tx.challengeFinaleArrivee.deleteMany).toHaveBeenCalledWith({
      where: {
        editionId: 3,
        discipline: 'vitesse_joueurs',
        OR: rouvrir.courses,
      },
    });
    expect(tx.challengeFinaleTirage.deleteMany).not.toHaveBeenCalled();
  });

  it('plus aucune arrivée : le tirage figé est supprimé', async () => {
    const { tx, repo } = monter();
    await repo.rouvrirCourses(rouvrir);
    expect(tx.challengeFinaleTirage.deleteMany).toHaveBeenCalledWith({
      where: { editionId: 3, discipline: 'vitesse_joueurs' },
    });
  });
});
