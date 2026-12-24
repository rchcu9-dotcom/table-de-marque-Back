import { PrismaSaisonTaRepository } from './prisma-saison-ta.repository';
import { BasculeConcurrenteError } from '../../domain/repositories/saison-ta.repository';

const del = (count: number) => ({
  deleteMany: jest.fn().mockResolvedValue({ count }),
});

function makePrisma() {
  const tx = {
    planningBasculeSaison: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    matchBut: del(4),
    matchPenalite: del(2),
    matchLive: del(3),
    matchPreparation: del(1),
    matchEvenement: del(9),
    planningMatchSlot: del(10),
    taMatch: del(78),
    taClassement: del(12),
    taJoueur: {
      ...del(150),
      update: jest.fn().mockResolvedValue({}),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    taEquipe: {
      deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
      update: jest.fn().mockResolvedValue({}),
      create: jest.fn().mockResolvedValue({}),
    },
  };
  const ordre: string[] = [];
  for (const [nom, d] of Object.entries(tx)) {
    if ('deleteMany' in d) {
      const fn = (d as { deleteMany: jest.Mock }).deleteMany;
      const impl = fn.getMockImplementation();
      fn.mockImplementation(async (...a: unknown[]) => {
        ordre.push(nom);
        return impl ? impl(...a) : { count: 0 };
      });
    }
  }
  const prisma = {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    taMatch: { findMany: jest.fn(), count: jest.fn().mockResolvedValue(78) },
    taEquipe: { findMany: jest.fn(), count: jest.fn().mockResolvedValue(16) },
    taClassement: { count: jest.fn().mockResolvedValue(12) },
    taJoueur: {
      count: jest.fn().mockResolvedValue(150),
      findMany: jest.fn().mockResolvedValue([]),
    },
    taConfiguration: { count: jest.fn().mockResolvedValue(1) },
    planningMatchSlot: {
      count: jest.fn().mockResolvedValue(10),
      findMany: jest.fn().mockResolvedValue([{ id: 1 }]),
    },
    matchLive: {
      count: jest.fn().mockResolvedValue(3),
      findMany: jest.fn().mockResolvedValue([]),
    },
    matchBut: {
      count: jest.fn().mockResolvedValue(4),
      findMany: jest.fn().mockResolvedValue([]),
    },
    matchPenalite: {
      count: jest.fn().mockResolvedValue(2),
      findMany: jest.fn().mockResolvedValue([]),
    },
    matchPreparation: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([]),
    },
    matchEvenement: {
      count: jest.fn().mockResolvedValue(9),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  return {
    prisma,
    tx,
    ordre,
    repo: new PrismaSaisonTaRepository(prisma as any),
  };
}

const AUTEUR = { utilisateurId: 1, auteurEmail: 'orga@example.test' };

describe('PrismaSaisonTaRepository', () => {
  it('statsMatchs : convertit les agrégats SQL (BigInt / Decimal en chaîne)', async () => {
    const { repo, prisma } = makePrisma();
    prisma.$queryRaw.mockResolvedValue([
      {
        total: BigInt(78),
        hors: '78',
        premiere: '2026-05-23 08:00:00',
        derniere: '2026-05-25 17:00:00',
      },
    ]);
    expect(
      await repo.statsMatchs({
        debut: '2027-05-14 00:00:00',
        finExclue: '2027-05-17 00:00:00',
      }),
    ).toEqual({
      total: 78,
      horsPlage: 78,
      premiere: '2026-05-23 08:00:00',
      derniere: '2026-05-25 17:00:00',
    });
    const sql = (prisma.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('FROM TA_MATCHS');
    expect(prisma.$queryRaw.mock.calls[0]).toContain('2027-05-14 00:00:00');
  });

  it('statsMatchs : table vide (SUM NULL)', async () => {
    const { repo, prisma } = makePrisma();
    prisma.$queryRaw.mockResolvedValue([
      { total: BigInt(0), hors: null, premiere: null, derniere: null },
    ]);
    expect(await repo.statsMatchs({ debut: 'a', finExclue: 'b' })).toEqual({
      total: 0,
      horsPlage: 0,
      premiere: null,
      derniere: null,
    });
  });

  it('compteurs : les 11 tables du dump', async () => {
    const { repo } = makePrisma();
    expect(await repo.compteurs()).toEqual({
      TA_MATCHS: 78,
      ta_equipes: 16,
      ta_classement: 12,
      ta_joueurs: 150,
      ta_configuration: 1,
      planning_match_slots: 10,
      match_live: 3,
      match_but: 4,
      match_penalite: 2,
      match_preparation: 1,
      match_evenements: 9,
    });
  });

  it('lireComplements : lit les 6 tables vidées en plus', async () => {
    const { repo } = makePrisma();
    const c = await repo.lireComplements();
    expect(Object.keys(c).sort()).toEqual([
      'match_but',
      'match_evenements',
      'match_live',
      'match_penalite',
      'match_preparation',
      'planning_match_slots',
    ]);
    expect(c.planning_match_slots).toEqual([{ id: 1 }]);
  });

  it('purger : statut conditionné à DUMP_OK, enfants de match_live d’abord, garde ta_equipes / ta_configuration', async () => {
    const { repo, tx, ordre } = makePrisma();
    const volumes = await repo.purger(7, AUTEUR);
    expect(tx.planningBasculeSaison.updateMany).toHaveBeenCalledWith({
      where: { id: 7, statut: 'DUMP_OK' },
      data: expect.objectContaining({
        statut: 'PURGEE',
        purgeAt: expect.any(Date),
        ...AUTEUR,
      }),
    });
    expect(ordre.indexOf('matchBut')).toBeLessThan(ordre.indexOf('matchLive'));
    expect(ordre.indexOf('matchPenalite')).toBeLessThan(
      ordre.indexOf('matchLive'),
    );
    expect(ordre).not.toContain('taEquipe');
    expect(tx.planningMatchSlot.deleteMany).toHaveBeenCalledWith({});
    expect(volumes).toEqual({
      match_but: 4,
      match_penalite: 2,
      match_live: 3,
      match_preparation: 1,
      match_evenements: 9,
      planning_match_slots: 10,
      TA_MATCHS: 78,
      ta_classement: 12,
      ta_joueurs: 150,
    });
    expect(tx.planningBasculeSaison.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { volumesPurges: volumes },
    });
  });

  it('purger : double clic → BasculeConcurrenteError, rien n’est supprimé', async () => {
    const { repo, tx, ordre } = makePrisma();
    tx.planningBasculeSaison.updateMany.mockResolvedValue({ count: 0 });
    await expect(repo.purger(7, AUTEUR)).rejects.toThrow(
      BasculeConcurrenteError,
    );
    expect(ordre).toEqual([]);
  });

  it('idsEquipesReferencees : EQUIPE_ID1 et EQUIPE_ID2 non nuls', async () => {
    const { repo, prisma } = makePrisma();
    prisma.taMatch.findMany.mockResolvedValue([
      { equipeId1: 1, equipeId2: 2 },
      { equipeId1: null, equipeId2: 3 },
    ]);
    expect([...(await repo.idsEquipesReferencees())].sort()).toEqual([1, 2, 3]);
  });

  it('listerEquipes : projection id / nom / lien référentiel', async () => {
    const { repo, prisma } = makePrisma();
    prisma.taEquipe.findMany.mockResolvedValue([
      { id: 1, equipe: 'A', equipeRefId: null },
    ]);
    expect(await repo.listerEquipes()).toEqual([
      { id: 1, equipe: 'A', equipeRefId: null },
    ]);
  });

  const plan = {
    creer: [
      { id: 20, equipe: 'Caen', image: 'caen', equipeRefId: 12, cle: 'ref:12' },
    ],
    mettreAJour: [
      {
        id: 5,
        equipe: 'Rouen',
        equipeRefId: 10,
        cle: 'ref:10',
        lieeParNom: false,
      },
    ],
    supprimer: [9, 11],
    taIdParCle: new Map(),
  };
  const volumes = {
    creees: 1,
    liees: 0,
    misesAJour: 1,
    supprimees: 2,
    equipes: [],
  };

  const planJoueursVide = {
    creer: [],
    mettreAJour: [],
    supprimer: [],
    conserver: [],
    postesInconnus: 0,
    total: 0,
  };

  it('appliquerSynchro avec journal : avance la bascule, supprime, met à jour (sans toucher aux couleurs), crée', async () => {
    const { repo, tx } = makePrisma();
    await repo.appliquerSynchro(plan, planJoueursVide, {
      basculeId: 7,
      volumes,
      auteur: AUTEUR,
    });
    expect(tx.planningBasculeSaison.updateMany).toHaveBeenCalledWith({
      where: { id: 7, statut: { in: ['PURGEE', 'EQUIPES_SYNCHRONISEES'] } },
      data: expect.objectContaining({
        statut: 'EQUIPES_SYNCHRONISEES',
        volumesEquipes: volumes,
      }),
    });
    expect(tx.taEquipe.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [9, 11] } },
    });
    expect(tx.taEquipe.update).toHaveBeenCalledWith({
      where: { id: 5 },
      data: { equipe: 'Rouen', equipeRefId: 10 },
    });
    expect(tx.taEquipe.create).toHaveBeenCalledWith({
      data: {
        id: 20,
        equipe: 'Caen',
        image: 'caen',
        couleurFont: '000000',
        couleurBack: 'ffffff',
        equipeRefId: 12,
      },
    });
  });

  it('appliquerSynchro sans journal (mode rejouable) : aucune écriture sur la bascule ; rien à supprimer', async () => {
    const { repo, tx } = makePrisma();
    await repo.appliquerSynchro({ ...plan, supprimer: [] }, planJoueursVide, null);
    expect(tx.planningBasculeSaison.updateMany).not.toHaveBeenCalled();
    expect(tx.taEquipe.deleteMany).not.toHaveBeenCalled();
    expect(tx.taJoueur.deleteMany).not.toHaveBeenCalled();
    expect(tx.taJoueur.update).not.toHaveBeenCalled();
    expect(tx.taJoueur.createMany).not.toHaveBeenCalled();
  });

  it('appliquerSynchro : bascule hors étape → BasculeConcurrenteError avant toute écriture d’équipe ou de joueur', async () => {
    const { repo, tx } = makePrisma();
    tx.planningBasculeSaison.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      repo.appliquerSynchro(
        plan,
        { ...planJoueursVide, supprimer: [3] },
        { basculeId: 7, volumes, auteur: AUTEUR },
      ),
    ).rejects.toThrow(BasculeConcurrenteError);
    expect(tx.taEquipe.create).not.toHaveBeenCalled();
    expect(tx.taJoueur.deleteMany).not.toHaveBeenCalled();
  });

  it('appliquerSynchro joueurs (cloture-1, J1/J4/J5) : supprime avant les équipes, met à jour l’identité seule, crée avec les performances vides legacy', async () => {
    const { repo, tx, ordre } = makePrisma();
    await repo.appliquerSynchro(
      plan,
      {
        creer: [
          { id: 30, equipeId: 20, numero: 1, position: 'G', nom: 'Petit', prenom: 'Max' },
        ],
        mettreAJour: [
          { id: 12, numero: 7, position: 'A', nom: 'Durand', prenom: 'Léo' },
        ],
        supprimer: [13, 14],
        conserver: [15],
        postesInconnus: 0,
        total: 3,
      },
      null,
    );
    expect(ordre.indexOf('taJoueur')).toBeLessThan(ordre.indexOf('taEquipe'));
    expect(tx.taJoueur.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [13, 14] } },
    });
    expect(tx.taJoueur.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: { numero: 7, position: 'A', nom: 'Durand', prenom: 'Léo' },
    });
    expect(tx.taJoueur.createMany).toHaveBeenCalledWith({
      data: [
        {
          id: 30,
          equipeId: 20,
          numero: 1,
          position: 'G',
          nom: 'Petit',
          prenom: 'Max',
          tempsSlalom: '0',
          timeSlalom: 0,
          nbPortes: 0,
          tempsVitesse: '0',
          timeVitesse: 0,
          tempsTotal: '0',
          gardienTempsAtelier: '0',
          gardienTimeAtelier: 0,
          gardienTempsVitesse: '0',
          gardienTimeVitesse: 0,
          gardienTempsTotal: '0',
          gardienTimeTotal: 0,
        },
      ],
    });
  });

  it('listerJoueurs : identité + indicateur aPerformances calculé', async () => {
    const { repo, prisma } = makePrisma();
    const vide = {
      timeSlalom: 0,
      nbPortes: 0,
      timeVitesse: 0,
      timeTotal: null,
      tir1: null,
      tir2: null,
      tir3: null,
      gardienNbBut: null,
      gardienTimeAtelier: 0,
      gardienTimeVitesse: 0,
      gardienTimeTotal: 0,
      qf: null,
      df: null,
      f: null,
      v: null,
      gardienDf: null,
      gardienF: null,
      gardienV: null,
    };
    prisma.taJoueur.findMany.mockResolvedValue([
      { id: 1, equipeId: 4, numero: 9, position: 'A', nom: 'A', prenom: 'B', ...vide },
      {
        id: 2,
        equipeId: 4,
        numero: 1,
        position: 'G',
        nom: 'C',
        prenom: 'D',
        ...vide,
        gardienTimeAtelier: 20631,
      },
    ]);
    expect(await repo.listerJoueurs()).toEqual([
      { id: 1, equipeId: 4, numero: 9, position: 'A', nom: 'A', prenom: 'B', aPerformances: false },
      { id: 2, equipeId: 4, numero: 1, position: 'G', nom: 'C', prenom: 'D', aPerformances: true },
    ]);
    expect(prisma.taJoueur.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { id: 'asc' } }),
    );
  });
});
