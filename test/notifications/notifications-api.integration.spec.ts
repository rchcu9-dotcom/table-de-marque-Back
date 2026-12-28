import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '@/auth/auth.guard';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import {
  CLES,
  ENDPOINT,
  ENV_ACTIF,
  poserEnv,
} from '@/notifications/__fixtures__/notifications.fixtures';
import { PLAFOND_ABONNEMENTS } from '@/notifications/application/use-cases/abonner.usecase';
import { NotificationsHttpModule } from '@/notifications/notifications-http.module';

// Routes /notifications/* en HTTP (contrat : doc/features/notifications.md) : vrai AuthGuard,
// vraie validation, vrai limiteur, vrais use cases. Seul Prisma est remplacé, en mémoire.

type Ligne = { empreinte: string; editionId: number; taEquipeId: number } & Record<string, unknown>;

function makePrisma(etape = 'TOURNOI_DEMARRE', nbTables = 2) {
  const lignes = new Map<string, Ligne>();
  const demain = new Date(Date.now() + 86_400_000);
  const vide = { count: 0 };
  return {
    lignes,
    prisma: {
      $queryRaw: jest.fn().mockResolvedValue([{ n: nbTables }]),
      $executeRaw: jest.fn().mockResolvedValue(0),
      inscUtilisateur: { findUnique: jest.fn().mockResolvedValue(null) },
      inscEdition: {
        findFirst: jest.fn().mockResolvedValue({
          id: 3,
          etape,
          affichagePlanningPublic: false,
          joursCompetition: [{ date: demain }],
        }),
      },
      taClassement: {
        findMany: jest.fn().mockResolvedValue([
          { equipe: 'Rennes', equipeId: 11 },
          { equipe: 'Méribel', equipeId: 12 },
        ]),
      },
      taEquipe: {
        findMany: jest.fn().mockResolvedValue([
          { id: 11, equipe: 'Rennes' },
          { id: 12, equipe: 'Méribel' },
        ]),
      },
      pushEnvoi: {
        updateMany: jest.fn().mockResolvedValue(vide),
        deleteMany: jest.fn().mockResolvedValue(vide),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      pushAbonnement: {
        upsert: jest.fn(({ where, create, update }) => {
          const l = lignes.get(where.empreinte);
          lignes.set(where.empreinte, l ? { ...l, ...update } : create);
          return Promise.resolve();
        }),
        findUnique: jest.fn(({ where }) => Promise.resolve(lignes.get(where.empreinte) ?? null)),
        count: jest.fn(() => Promise.resolve(lignes.size)),
        deleteMany: jest.fn(({ where }) => {
          for (const e of where.empreinte?.in ?? []) lignes.delete(e);
          return Promise.resolve(vide);
        }),
      },
    },
  };
}

const KEYS = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };
const corps = (p: Record<string, unknown> = {}, abonnement: Record<string, unknown> = {}) => ({
  equipeId: 'Rennes',
  langue: 'fr',
  // Forme exacte de PushSubscription.toJSON(), expirationTime compris.
  abonnement: { endpoint: ENDPOINT, expirationTime: null, keys: KEYS, ...abonnement },
  ...p,
});

describe('/notifications/*', () => {
  let app: INestApplication;
  let m: ReturnType<typeof makePrisma>;
  let avertir: jest.SpyInstance;

  async function demarrer(env: Parameters<typeof poserEnv>[0] = ENV_ACTIF, etape?: string, nbTables?: number) {
    process.env.JWT_SECRET ??= 'secret-de-test';
    poserEnv(env);
    m = makePrisma(etape, nbTables);
    const { AuthModule } = jest.requireActual<typeof import('@/auth/auth.module')>('@/auth/auth.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule, NotificationsHttpModule],
      providers: [{ provide: APP_GUARD, useExisting: AuthGuard }],
    })
      .overrideProvider(PrismaService)
      .useValue(m.prisma)
      .compile();
    app = moduleRef.createNestApplication();
    // Même réglage que main.ts.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  }
  beforeEach(() => {
    avertir = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterEach(async () => {
    await app.close();
    jest.restoreAllMocks();
    poserEnv();
  });

  const post = (route: string, body: object) =>
    request(app.getHttpServer()).post(`/notifications/${route}`).send(body);
  const etat = async () => (await post('abonnement/etat', { endpoint: ENDPOINT })).body;

  it('configuration : active avec la clé publique, jamais la clé privée ni de cache', async () => {
    await demarrer();
    const res = await request(app.getHttpServer()).get('/notifications/configuration');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ active: true, clePublique: CLES.publicKey });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('parcours sans compte : abonner, changer d’équipe, relire, désabonner', async () => {
    await demarrer();
    const abonne = await post('abonnement', corps());
    expect([abonne.status, abonne.body]).toEqual([200, { equipeId: 'Rennes' }]);
    await expect(etat()).resolves.toEqual({ equipeId: 'Rennes' });

    // Casse différente : l'identifiant public est renvoyé.
    const change = await post('abonnement', corps({ equipeId: 'MÉRIBEL', langue: 'en' }));
    expect(change.body).toEqual({ equipeId: 'Méribel' });
    expect(m.lignes.size).toBe(1);
    expect([...m.lignes.values()][0]).toMatchObject({ editionId: 3, taEquipeId: 12, langue: 'en', endpoint: ENDPOINT, ...KEYS });

    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(204);
    await expect(etat()).resolves.toEqual({ equipeId: null });
    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(204);
  });

  it('clés avec remplissage « = » : enregistrées sans', async () => {
    await demarrer();
    await post('abonnement', corps({}, { keys: { p256dh: `${KEYS.p256dh}=`, auth: `${KEYS.auth}==` } }));
    expect([...m.lignes.values()][0]).toMatchObject(KEYS);
  });

  it.each([
    ['équipe absente', corps({ equipeId: undefined })],
    ['équipe vide', corps({ equipeId: '' })],
    ['langue inconnue', corps({ langue: 'de' })],
    ['abonnement absent', corps({ abonnement: undefined })],
    ['clés absentes', corps({}, { keys: undefined })],
    ['p256dh trop courte', corps({}, { keys: { ...KEYS, p256dh: 'B' } })],
    ['auth invalide', corps({}, { keys: { ...KEYS, auth: '+'.repeat(22) } })],
    ['adresse trop longue', corps({}, { endpoint: `${ENDPOINT}${'x'.repeat(2000)}` })],
    ['champ inconnu', corps({ admin: true })],
  ])('400 : %s', async (_cas, body) => {
    await demarrer();
    expect((await post('abonnement', body)).status).toBe(400);
    expect(m.lignes.size).toBe(0);
  });

  it('400 : adresse étrangère, sur les trois routes ; seul l’hôte est journalisé', async () => {
    await demarrer();
    const endpoint = 'https://exemple.fr/secret';
    for (const [route, body] of [
      ['abonnement', corps({}, { endpoint })],
      ['abonnement/etat', { endpoint }],
      ['desabonnement', { endpoint }],
    ] as const) {
      const res = await post(route, body);
      expect([route, res.status, res.body.code]).toEqual([route, 400, 'ADRESSE_PUSH_REFUSEE']);
    }
    const lignes = avertir.mock.calls.flat().join('\n');
    expect(lignes).toContain('exemple.fr');
    expect(lignes).not.toContain('secret');
  });

  it.each(['Lyon', 'A1'])('404 : équipe « %s »', async (equipeId) => {
    await demarrer();
    const res = await post('abonnement', corps({ equipeId }));
    expect([res.status, res.body.code]).toEqual([404, 'EQUIPE_INCONNUE']);
  });

  it('plafond : 503 pour un nouvel appareil, un abonné peut encore changer d’équipe', async () => {
    await demarrer();
    await post('abonnement', corps());
    m.prisma.pushAbonnement.count.mockResolvedValue(PLAFOND_ABONNEMENTS);
    const nouveau = await post('abonnement', corps({}, { endpoint: `${ENDPOINT}-2` }));
    expect([nouveau.status, nouveau.body.code]).toEqual([503, 'NOTIFICATIONS_COMPLET']);
    expect((await post('abonnement', corps({ equipeId: 'Méribel' }))).status).toBe(200);
  });

  it('abonnement d’une édition précédente : état null, et il est remplacé', async () => {
    await demarrer();
    await post('abonnement', corps());
    [...m.lignes.values()][0].editionId = 2;
    await expect(etat()).resolves.toEqual({ equipeId: null });
    await post('abonnement', corps());
    await expect(etat()).resolves.toEqual({ equipeId: 'Rennes' });
  });

  it.each([
    ['sans clés VAPID', {}, 'TOURNOI_DEMARRE'],
    ['planning non public', ENV_ACTIF, 'CLOTUREE'],
  ])('fonction inactive (%s) : masquée, 503 à l’abonnement, désabonnement possible', async (_cas, env, etape) => {
    await demarrer(env, etape);
    const config = await request(app.getHttpServer()).get('/notifications/configuration');
    expect(config.body).toEqual({ active: false, clePublique: null });
    const res = await post('abonnement', corps());
    expect([res.status, res.body.code]).toEqual([503, 'NOTIFICATIONS_INACTIVES']);
    await expect(etat()).resolves.toEqual({ equipeId: null });
    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(204);
  });

  it('tables absentes : inactive, et le désabonnement répond 204 sans écrire', async () => {
    await demarrer(ENV_ACTIF, 'TOURNOI_DEMARRE', 0);
    expect((await post('abonnement', corps())).status).toBe(503);
    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(204);
    expect(m.prisma.pushAbonnement.deleteMany).not.toHaveBeenCalled();
  });

  it('API en lecture seule : 403 en écriture, lecture possible', async () => {
    await demarrer({ ...ENV_ACTIF, API_READ_ONLY: 'true' });
    expect((await post('abonnement', corps())).status).toBe(403);
    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(403);
    await expect(etat()).resolves.toEqual({ equipeId: null });
  });

  it('429 au-delà de NOTIFICATIONS_THROTTLE_LIMIT, compté par route', async () => {
    await demarrer({ ...ENV_ACTIF, NOTIFICATIONS_THROTTLE_LIMIT: '2' });
    const statuts: number[] = [];
    for (let i = 0; i < 3; i++) statuts.push((await post('abonnement', corps())).status);
    expect(statuts).toEqual([200, 200, 429]);
    expect((await post('desabonnement', { endpoint: ENDPOINT })).status).toBe(204);
  });
});
