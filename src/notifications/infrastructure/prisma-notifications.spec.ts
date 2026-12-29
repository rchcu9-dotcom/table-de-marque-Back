import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { PENDANT } from '../__fixtures__/notifications.fixtures';
import { PrismaAbonnementsRepository } from './prisma-abonnements.repository';
import { PrismaContexteAppelReader } from './prisma-contexte-appel.reader';
import { PrismaEnvoisRepository } from './prisma-envois.repository';
import { PrismaEquipesReader } from './prisma-equipes.reader';
import { PrismaEtatNotificationsReader } from './prisma-etat-notifications.reader';

// Requêtes émises. L'effet réel du SQL (unicité, réservation) se vérifie sur MariaDB :
// scripts/table-de-marque-test-db/smoke-notifications.ts.

const p = (v: unknown) => v as PrismaService;
const sql = (f: jest.Mock) =>
  (f.mock.calls[0][0] as string[]).join('?').replace(/\s+/g, ' ');

describe('PrismaAbonnementsRepository', () => {
  const table = {
    upsert: jest.fn(),
    findUnique: jest.fn(),
    count: jest.fn(),
    deleteMany: jest.fn().mockResolvedValue({ count: 4 }),
  };
  const repo = new PrismaAbonnementsRepository(p({ pushAbonnement: table }));
  beforeEach(() => jest.clearAllMocks());

  it('une ligne par appareil : créée ou remplacée', async () => {
    const donnees = { endpoint: 'e', p256dh: 'p', auth: 'a', taEquipeId: 11, langue: 'fr' as const, editionId: 3 };
    await repo.enregistrer({ empreinte: 'x', ...donnees });
    expect(table.upsert).toHaveBeenCalledWith({
      where: { empreinte: 'x' },
      create: { empreinte: 'x', ...donnees },
      update: donnees,
    });
  });

  it('trouver et compter', async () => {
    table.findUnique.mockResolvedValue({ editionId: 3, taEquipeId: 11 });
    table.count.mockResolvedValue(7);
    await expect(repo.trouver('x')).resolves.toEqual({ editionId: 3, taEquipeId: 11 });
    await expect(repo.compter(3)).resolves.toBe(7);
    expect(table.count).toHaveBeenCalledWith({ where: { editionId: 3 } });
  });

  it('supprimer une liste vide ne touche pas la base', async () => {
    await repo.supprimer([]);
    expect(table.deleteMany).not.toHaveBeenCalled();
    await repo.supprimer(['x']);
    expect(table.deleteMany).toHaveBeenCalledWith({ where: { empreinte: { in: ['x'] } } });
  });

  it('purger : tout, ou les autres éditions', async () => {
    await expect(repo.purger(null)).resolves.toBe(4);
    await repo.purger(3);
    expect(table.deleteMany.mock.calls).toEqual([
      [{ where: {} }],
      [{ where: { editionId: { not: 3 } } }],
    ]);
  });
});

describe('PrismaEnvoisRepository', () => {
  const pushEnvoi = {
    updateMany: jest.fn().mockResolvedValue({ count: 2 }),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    deleteMany: jest.fn().mockResolvedValue({ count: 5 }),
  };
  const pushAbonnement = { findMany: jest.fn() };
  const $executeRaw = jest.fn();
  const repo = new PrismaEnvoisRepository(p({ pushEnvoi, pushAbonnement, $executeRaw }));
  beforeEach(() => jest.clearAllMocks());

  it('creer : un envoi par abonné de l’équipe, valeurs passées en paramètres', async () => {
    await repo.creer(3, { type: 'VESTIAIRE', activite: 12, taEquipeId: 11, appelAt: PENDANT });
    expect(sql($executeRaw)).toMatch(/INSERT INTO push_envois .* FROM push_abonnements a WHERE a\.edition_id = \? AND a\.ta_equipe_id = \?/);
    expect($executeRaw.mock.calls[0].slice(1, 7)).toEqual(['VESTIAIRE', 12, PENDANT, PENDANT, 3, 11]);
  });

  it('creer : même condition de relance partout, et `statut` est modifié en dernier', async () => {
    await repo.creer(3, { type: 'VESTIAIRE', activite: 12, taEquipeId: 11, appelAt: PENDANT });
    const maj = sql($executeRaw).split('ON DUPLICATE KEY UPDATE')[1];
    const colonnes = [...maj.matchAll(/(\w+) += IF\(\?,/g)].map((m) => m[1]);
    expect(colonnes).toEqual(['appel_at', 'tentatives', 'prochaine_at', 'statut']);
    const conditions = $executeRaw.mock.calls[0].slice(7);
    expect(new Set(conditions).size).toBe(1);
    expect(conditions).toHaveLength(4);
  });

  it('liberer : seulement les lignes encore réservées par ce jeton, tentative non comptée', async () => {
    await repo.liberer('jeton', PENDANT);
    expect(pushEnvoi.updateMany).toHaveBeenCalledWith({
      where: { reservePar: 'jeton', statut: 'EN_COURS' },
      data: { statut: 'EN_ATTENTE', prochaineAt: PENDANT, reservePar: null, tentatives: { decrement: 1 } },
    });
  });

  it('abandonnerInterrompus : réservations expirées seulement', async () => {
    await expect(repo.abandonnerInterrompus(PENDANT)).resolves.toBe(2);
    expect(pushEnvoi.updateMany).toHaveBeenCalledWith({
      where: { statut: 'EN_COURS', prochaineAt: { lt: PENDANT } },
      data: { statut: 'ECHEC', dernierCode: 'INTERROMPU', prochaineAt: null, reservePar: null },
    });
  });

  it('reserver : rien à faire, aucune lecture', async () => {
    $executeRaw.mockResolvedValue(0);
    await expect(repo.reserver('j', PENDANT, PENDANT, 50, 'APPELS')).resolves.toEqual([]);
    expect(pushEnvoi.findMany).not.toHaveBeenCalled();
  });

  it.each([
    ['APPELS', ['VESTIAIRE', 'CHALLENGE_J1']],
    ['ANNONCES', ['REPAS', 'BUT']],
  ] as const)('voie %s : seulement ses types, pour réserver comme pour le réveil', async (voie, types) => {
    $executeRaw.mockResolvedValue(0);
    await repo.reserver('j', PENDANT, PENDANT, 50, voie);
    expect(sql($executeRaw)).toMatch(/statut = 'EN_ATTENTE' AND prochaine_at <= \? AND type IN \(\?\)/);
    expect($executeRaw.mock.calls[0]).toContainEqual(expect.objectContaining({ values: types }));
    pushEnvoi.findFirst.mockResolvedValue(null);
    await repo.prochaineEcheance(voie);
    expect(pushEnvoi.findFirst.mock.calls[0][0].where).toEqual({ statut: 'EN_ATTENTE', type: { in: types } });
  });

  it('annoncer : abonnés des équipes données ; `appel_at`, lu par la condition, est modifié en dernier', async () => {
    await repo.annoncer(3, { type: 'BUT', activite: 87, taEquipeIds: [11, 10], appelAt: PENDANT });
    expect(sql($executeRaw)).toMatch(/INSERT INTO push_envois .* FROM push_abonnements a WHERE a\.edition_id = \? AND a\.ta_equipe_id IN \(\?\)/);
    expect($executeRaw.mock.calls[0].slice(1, 6)).toEqual(['BUT', 87, PENDANT, PENDANT, 3]);
    expect($executeRaw.mock.calls[0][6]).toMatchObject({ values: [11, 10] });
    const maj = sql($executeRaw).split('ON DUPLICATE KEY UPDATE')[1];
    expect([...maj.matchAll(/(\w+) += IF\(/g)].map((m) => m[1])).toEqual(['tentatives', 'prochaine_at', 'statut', 'appel_at']);
  });

  it('annoncer sans équipe : aucune requête', async () => {
    await repo.annoncer(3, { type: 'BUT', activite: 87, taEquipeIds: [], appelAt: PENDANT });
    expect($executeRaw).not.toHaveBeenCalled();
  });

  it('reserver : l’abonnement est écarté s’il a disparu, changé d’équipe ou d’édition', async () => {
    $executeRaw.mockResolvedValue(4);
    const envoi = (empreinte: string) => ({ id: 1, empreinte, taEquipeId: 11, editionId: 3, type: 'VESTIAIRE' });
    pushEnvoi.findMany.mockResolvedValue(['ok', 'parti', 'equipe', 'edition'].map(envoi));
    pushAbonnement.findMany.mockResolvedValue([
      { empreinte: 'ok', taEquipeId: 11, editionId: 3, langue: 'fr' },
      { empreinte: 'equipe', taEquipeId: 10, editionId: 3, langue: 'fr' },
      { empreinte: 'edition', taEquipeId: 11, editionId: 2, langue: 'fr' },
    ]);
    const lot = await repo.reserver('jeton', PENDANT, PENDANT, 50, 'APPELS');
    expect(lot.map((r) => r.abonnement?.empreinte ?? null)).toEqual(['ok', null, null, null]);
    expect(pushEnvoi.findMany).toHaveBeenCalledWith({ where: { reservePar: 'jeton', statut: 'EN_COURS' } });
  });

  it.each([
    [{ statut: 'ENVOYE' as const, code: '201', envoyeAt: PENDANT }, { prochaineAt: null, envoyeAt: PENDANT }],
    [{ statut: 'EN_ATTENTE' as const, code: '503', prochaineAt: PENDANT }, { prochaineAt: PENDANT, envoyeAt: null }],
    [{ statut: 'ECHEC' as const, code: 'X'.repeat(30) }, { prochaineAt: null, envoyeAt: null }],
  ])('conclure $statut : seulement les lignes encore réservées par ce jeton', async (conclusion, dates) => {
    await repo.conclure('jeton', [1, 2], conclusion);
    expect(pushEnvoi.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [1, 2] }, reservePar: 'jeton', statut: 'EN_COURS' },
      // dernier_code est un VARCHAR(20).
      data: { statut: conclusion.statut, dernierCode: conclusion.code.slice(0, 20), reservePar: null, ...dates },
    });
  });

  it('prochaineEcheance, supprimerVestiaire, purger', async () => {
    pushEnvoi.findFirst.mockResolvedValueOnce({ prochaineAt: PENDANT }).mockResolvedValueOnce(null);
    await expect(repo.prochaineEcheance('APPELS')).resolves.toEqual(PENDANT);
    await expect(repo.prochaineEcheance('ANNONCES')).resolves.toBeNull();
    await repo.supprimerVestiaire(3);
    await expect(repo.purger(null)).resolves.toBe(5);
    await repo.purger(3);
    expect(pushEnvoi.deleteMany.mock.calls).toEqual([
      [{ where: { editionId: 3, type: 'VESTIAIRE' } }],
      [{ where: {} }],
      [{ where: { editionId: { not: 3 } } }],
    ]);
  });
});

describe('PrismaContexteAppelReader', () => {
  const MATCH = { EQUIPE1: 'Rennes', EQUIPE2: 'Brest', EQUIPE_ID1: 11, EQUIPE_ID2: 10, HEURE: '14:30' };
  const lire = (
    taEquipeId: number,
    preparation: object | null,
    match: object | null = MATCH,
  ) =>
    new PrismaContexteAppelReader(
      p({
        matchPreparation: { findUnique: jest.fn().mockResolvedValue(preparation) },
        $queryRaw: jest.fn().mockResolvedValue(match ? [match] : []),
      }),
    ).lire({ type: 'VESTIAIRE', activite: 12, taEquipeId, editionId: 3 });
  const deux = { equipe1AppeleeAt: PENDANT, equipe2AppeleeAt: PENDANT };

  it('chaque équipe a son nom et son adversaire', async () => {
    await expect(lire(11, deux)).resolves.toMatchObject({ equipeNom: 'Rennes', match: { heure: '14:30', adversaire: 'Brest' } });
    await expect(lire(10, deux)).resolves.toMatchObject({ equipeNom: 'Brest', match: { heure: '14:30', adversaire: 'Rennes' } });
  });

  it('adversaire non résolu : null, pas « Vainqueur M3 »', async () => {
    const r = await lire(11, deux, { ...MATCH, EQUIPE2: 'Vainqueur M3', EQUIPE_ID2: null });
    expect(r?.match?.adversaire).toBeNull();
  });

  it.each([
    ['appel annulé', 11, { ...deux, equipe1AppeleeAt: null }, MATCH],
    ['autre équipe seulement appelée', 10, { ...deux, equipe2AppeleeAt: null }, MATCH],
    ['aucune préparation', 11, null, MATCH],
    ['match disparu', 11, deux, null],
    ['équipe qui ne joue plus ce match', 99, deux, MATCH],
  ])('null si %s', async (_cas, equipe, preparation, match) => {
    await expect(lire(equipe, preparation, match)).resolves.toBeNull();
  });

  it('but : délégué au lecteur des buts', async () => {
    const lireBut = jest.fn().mockResolvedValue(null);
    const envoi = { type: 'BUT' as const, activite: 87, taEquipeId: 11, editionId: 3, appelAt: PENDANT };
    await expect(new PrismaContexteAppelReader(p({}), {} as any, { lireBut } as any).lire(envoi)).resolves.toBeNull();
    expect(lireBut).toHaveBeenCalledWith(envoi);
  });

  it('challenge : nom de l’équipe, null si elle a disparu', async () => {
    const findUnique = jest.fn().mockResolvedValueOnce({ equipe: 'Rennes' }).mockResolvedValueOnce(null);
    const reader = new PrismaContexteAppelReader(p({ taEquipe: { findUnique } }));
    const appel = { type: 'CHALLENGE_J1' as const, activite: 0, taEquipeId: 11, editionId: 3 };
    await expect(reader.lire(appel)).resolves.toEqual({ ...appel, equipeNom: 'Rennes' });
    await expect(reader.lire(appel)).resolves.toBeNull();
  });
});

describe('PrismaEtatNotificationsReader', () => {
  it('tablesPresentes : les deux tables, mémorisé seulement une fois vrai', async () => {
    const $queryRaw = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ n: 1n }])
      .mockResolvedValueOnce([{ n: 2n }]);
    const reader = new PrismaEtatNotificationsReader(p({ $queryRaw }));
    const lus: boolean[] = [];
    for (let i = 0; i < 4; i++) lus.push(await reader.tablesPresentes());
    expect(lus).toEqual([false, false, true, true]);
    expect($queryRaw).toHaveBeenCalledTimes(3);
  });

  it('editionActive : la plus récente hors préparation, sans l’image du RIB', async () => {
    const jour = new Date('2027-05-22');
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ id: 3, etape: 'CLOTUREE', affichagePlanningPublic: true, joursCompetition: [{ date: jour }] })
      .mockResolvedValueOnce(null);
    const reader = new PrismaEtatNotificationsReader(p({ inscEdition: { findFirst } }));
    await expect(reader.editionActive()).resolves.toEqual({
      id: 3, etape: 'CLOTUREE', affichagePlanningPublic: true, jours: [jour],
    });
    await expect(reader.editionActive()).resolves.toBeNull();
    const arg = findFirst.mock.calls[0][0];
    expect(arg.where).toEqual({ etape: { not: 'CREATION_NOUVEAU_TOURNOI' } });
    expect(Object.keys(arg.select).sort()).toEqual(['affichagePlanningPublic', 'etape', 'id', 'joursCompetition']);
  });
});

it('PrismaEquipesReader : noms publics des poules du J1, et toutes les équipes', async () => {
  const taClassement = { findMany: jest.fn().mockResolvedValue([{ equipe: 'Rennes', equipeId: 11 }]) };
  const taEquipe = { findMany: jest.fn().mockResolvedValue([{ id: 11, equipe: 'RENNES' }]) };
  const reader = new PrismaEquipesReader(p({ taClassement, taEquipe }));
  await expect(reader.nomsPublics()).resolves.toEqual([{ nom: 'Rennes', id: 11 }]);
  await expect(reader.equipes()).resolves.toEqual([{ nom: 'RENNES', id: 11 }]);
  expect(taClassement.findMany.mock.calls[0][0].where).toEqual({ groupeNom: { in: ['A', 'B', 'C', 'D'] } });
});
