import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '@/auth/auth.guard';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import {
  makeLigne,
  makePrismaMemoire,
  poserEnv,
} from '@/evenements/__fixtures__/evenements.memoire';
import { EvenementsHttpModule } from '@/evenements/evenements-http.module';

// GET /v1/evenements en HTTP (ADR-009), critères 7 à 9 : vrais guards, vraie validation,
// vrai limiteur. Seul Prisma est remplacé.

const JETON = 'jeton-systeme-video';
const ROUTE = '/v1/evenements';
// Passé : un événement de moins de 2 s n'est pas encore visible.
const enregistreAt = new Date('2026-05-15T08:00:00.000Z');

describe('GET /v1/evenements', () => {
  let app: INestApplication;
  let prisma: ReturnType<typeof makePrismaMemoire>['prisma'];
  let jwt: JwtService;

  beforeEach(async () => {
    process.env.JWT_SECRET ??= 'secret-de-test';
    poserEnv({ EVENEMENTS_API_TOKEN: JETON });
    const { AuthModule } =
      jest.requireActual<typeof import('@/auth/auth.module')>(
        '@/auth/auth.module',
      );
    ({ prisma } = makePrismaMemoire([
      makeLigne({ id: 10, enregistreAt }),
      makeLigne({ id: 11, numMatch: 13, enregistreAt }),
      makeLigne({
        id: 12,
        enregistreAt,
        type: 'BUT_AJOUTE',
        actionJson: '{"ref":"but:87"}',
        envoiStatut: 'ECHEC',
      }),
    ]));
    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule, EvenementsHttpModule],
      providers: [{ provide: APP_GUARD, useExisting: AuthGuard }],
    })
      .overrideProvider(PrismaService)
      .useValue({
        ...prisma,
        inscUtilisateur: {
          findUnique: jest.fn().mockResolvedValue({
            id: 1,
            providerUid: 'g1',
            role: 'ORGANISATEUR',
          }),
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    // Même réglage que main.ts.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    jwt = moduleRef.get(JwtService, { strict: false });
  });
  afterEach(async () => {
    await app.close();
    poserEnv();
  });

  const lire = (
    query = '',
    autorisation: string | null = `Bearer ${JETON}`,
  ) => {
    const appel = request(app.getHttpServer()).get(`${ROUTE}${query}`);
    return autorisation ? appel.set('Authorization', autorisation) : appel;
  };

  it('jeton valide : 200, contrat complet, jamais mis en cache', async () => {
    const res = await lire();
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.curseur).toBe(12);
    expect(res.body.suite).toBe(false);
    expect(res.body.evenements.map((e: { id: number }) => e.id)).toEqual([
      10, 11, 12,
    ]);
    expect(res.body.evenements[2]).toStrictEqual({
      id: 12,
      version: 1,
      type: 'BUT_AJOUTE',
      numMatch: 12,
      survenuAt: '2027-05-15T08:00:00.000Z',
      precision: 'DIRECT',
      enregistreAt: '2026-05-15T08:00:00.000Z',
      tempsJeuSecondes: 0,
      score: { equipe1: 0, equipe2: 0 },
      action: { ref: 'but:87' },
    });
  });

  it('filtre par match et reprend au curseur', async () => {
    const res = await lire('?numMatch=12&apres=10&limite=1');
    expect(res.body).toMatchObject({ curseur: 12, suite: false });
    expect(res.body.evenements).toHaveLength(1);
  });

  it.each([
    ['absent', null],
    ['faux', 'Bearer autre'],
    ['vide', 'Bearer '],
    ['sans préfixe Bearer', JETON],
    ['tronqué', `Bearer ${JETON.slice(0, -1)}`],
  ])('jeton %s : 401, sans lecture en base', async (_cas, autorisation) => {
    const res = await lire('', autorisation);
    expect(res.status).toBe(401);
    expect(prisma.matchEvenement.findMany).not.toHaveBeenCalled();
  });

  it('JWT valide d’un ORGANISATEUR : 401', async () => {
    const res = await lire('', `Bearer ${jwt.sign({ sub: 'g1' })}`);
    expect(res.status).toBe(401);
  });

  it('jeton non configuré sur le serveur : 401 pour tous', async () => {
    poserEnv();
    expect((await lire()).status).toBe(401);
    expect((await lire('', 'Bearer ')).status).toBe(401);
    expect((await lire('', 'Bearer undefined')).status).toBe(401);
  });

  it.each([
    'limite=0',
    'limite=501',
    'limite=abc',
    'apres=-1',
    'apres=1.5',
    'apres=2147483648',
    'numMatch=0',
    'numMatch=abc',
    'inconnu=1',
  ])('?%s : 400', async (query) => {
    expect((await lire(`?${query}`)).status).toBe(400);
  });

  it('limite=500 : accepté', async () => {
    expect((await lire('?limite=500')).status).toBe(200);
  });

  it('121e appel dans la minute : 429', async () => {
    const statuts: number[] = [];
    for (let i = 0; i < 121; i++) statuts.push((await lire()).status);
    expect(statuts.slice(0, 120).every((s) => s === 200)).toBe(true);
    expect(statuts[120]).toBe(429);
  });
});
