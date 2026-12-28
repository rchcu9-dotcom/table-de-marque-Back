import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@/auth/auth.guard';
import { AuthPrismaService } from '@/auth/auth-prisma.service';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { NotifierAppel } from '@/notifications/domain/notifier-appel';
import { TableDeMarquePreparationController } from '@/table-de-marque/infrastructure/http/table-de-marque-preparation.controller';
import { GetMatchPreparationUseCase } from '@/table-de-marque/application/use-cases/get-match-preparation.usecase';
import { MettreAJourPreparationUseCase } from '@/table-de-marque/application/use-cases/mettre-a-jour-preparation.usecase';
import { MATCH_PREPARATION_REPOSITORY } from '@/table-de-marque/domain/repositories/match-preparation.repository';
import { MATCH_LIVE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-live.repository';
import { MatchPreparation } from '@/table-de-marque/domain/entities/match-preparation.entity';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';

// docs/specs/tdm-appel-equipes-et-preparation.md — parcours HTTP complet sur le vrai routeur,
// le vrai AuthGuard, le ValidationPipe de main.ts, les vrais use cases et le vrai
// MatchStreamService. Seuls les repositories sont en mémoire (TA_MATCHS, match_live).

const SECRET = 'secret-de-test';

const UTILISATEURS: Record<string, { id: number; role: string }> = {
  'uid-tdm': { id: 11, role: 'TABLE_DE_MARQUE' },
  'uid-orga': { id: 12, role: 'ORGANISATEUR' },
  'uid-resp': { id: 13, role: 'RESPONSABLE_EQUIPE' },
};

describe('Préparation du match — HTTP (intégration)', () => {
  let app: INestApplication;
  let base: string;
  let jwt: JwtService;
  let stream: MatchStreamService;
  const preparations = new Map<number, MatchPreparation>();
  const etats = new Map<number, MatchLiveEtat>();
  // N°29 : deux équipes connues ; N°31 : équipe 2 = place non résolue.
  const taMatchs = new Map<number, { equipeId1: number | null; equipeId2: number | null }>([
    [29, { equipeId1: 10, equipeId2: 20 }],
    [31, { equipeId1: 30, equipeId2: null }],
  ]);

  const token = (sub: string) => jwt.signAsync({ sub, email: `${sub}@x.fr` });

  async function appel(
    methode: 'GET' | 'PATCH',
    numMatch: number | string,
    opts: { sub?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (opts.sub) headers.Authorization = `Bearer ${await token(opts.sub)}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}/table-de-marque/matches/${numMatch}/preparation`, {
      method: methode,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const texte = await res.text();
    return { status: res.status, body: texte ? JSON.parse(texte) : undefined };
  }

  beforeAll(async () => {
    process.env.JWT_SECRET ??= SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET })],
      controllers: [TableDeMarquePreparationController],
      providers: [
        AuthGuard,
        { provide: NotifierAppel, useValue: { signaler: jest.fn() } },
        { provide: APP_GUARD, useExisting: AuthGuard },
        {
          provide: AuthPrismaService,
          useValue: {
            inscUtilisateur: {
              findUnique: async ({ where }: { where: { providerUid: string } }) => {
                const u = UTILISATEURS[where.providerUid];
                return u
                  ? { ...u, providerUid: where.providerUid, email: 'x@x.fr', displayName: null, pseudo: null }
                  : null;
              },
            },
          },
        },
        MatchStreamService,
        GetMatchPreparationUseCase,
        MettreAJourPreparationUseCase,
        {
          provide: MATCH_PREPARATION_REPOSITORY,
          useValue: {
            findByNumMatch: async (n: number) => preparations.get(n) ?? null,
            upsert: async (p: MatchPreparation) => {
              const saved = new MatchPreparation(
                p.numMatch,
                p.equipe1AppeleeAt,
                p.equipe2AppeleeAt,
                p.feuillesVerifiees,
                p.arbitresPresents,
                p.updatedBy,
                new Date(),
              );
              preparations.set(p.numMatch, saved);
              return saved;
            },
            findEquipesDuMatch: async (n: number) => taMatchs.get(n) ?? null,
          },
        },
        {
          provide: MATCH_LIVE_REPOSITORY,
          useValue: {
            findByNumMatch: async (n: number) => {
              const etat = etats.get(n);
              return etat ? new MatchLive(n, etat, 0, false, null, 0, 0, new Date(), new Date()) : null;
            },
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    jwt = moduleRef.get(JwtService);
    stream = moduleRef.get(MatchStreamService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    preparations.clear();
    etats.clear();
  });

  describe('accès', () => {
    it.each(['GET', 'PATCH'] as const)('%s sans token : 401', async (methode) => {
      const { status } = await appel(methode, 29, {
        body: methode === 'PATCH' ? { feuillesVerifiees: true } : undefined,
      });
      expect(status).toBe(401);
    });

    it.each(['GET', 'PATCH'] as const)('%s par un responsable d’équipe : 403', async (methode) => {
      const { status } = await appel(methode, 29, {
        sub: 'uid-resp',
        body: methode === 'PATCH' ? { feuillesVerifiees: true } : undefined,
      });
      expect(status).toBe(403);
      expect(preparations.size).toBe(0);
    });

    it.each(['uid-tdm', 'uid-orga'])('GET autorisé pour %s', async (sub) => {
      const { status } = await appel('GET', 29, { sub });
      expect(status).toBe(200);
    });
  });

  it('parcours : appeler A, appeler B, feuilles, arbitres → complet, avec un événement SSE par étape', async () => {
    const evenements: any[] = [];
    const sub = stream.observe().subscribe((e) => evenements.push(e));

    const initial = await appel('GET', 29, { sub: 'uid-tdm' });
    expect(initial.body).toMatchObject({
      numMatch: 29,
      equipe1: { connue: true, appeleeAt: null },
      equipe2: { connue: true, appeleeAt: null },
      complete: false,
    });

    const a = await appel('PATCH', 29, { sub: 'uid-tdm', body: { equipe1Appelee: true } });
    expect(a.status).toBe(200);
    expect(a.body.equipe1.appeleeAt).toEqual(expect.any(String));
    const heureA = a.body.equipe1.appeleeAt;

    await appel('PATCH', 29, { sub: 'uid-orga', body: { equipe2Appelee: true } });
    await appel('PATCH', 29, { sub: 'uid-tdm', body: { feuillesVerifiees: true } });
    const fin = await appel('PATCH', 29, { sub: 'uid-tdm', body: { arbitresPresents: true } });

    expect(fin.body).toMatchObject({
      equipe1: { appeleeAt: heureA },
      feuillesVerifiees: true,
      arbitresPresents: true,
      complete: true,
    });
    expect(preparations.get(29)?.updatedBy).toBe(11);

    // Second poste : relecture identique.
    const relu = await appel('GET', 29, { sub: 'uid-orga' });
    expect(relu.body).toEqual(fin.body);

    sub.unsubscribe();
    expect(evenements.map((e) => e.type)).toEqual(Array(4).fill('match-preparation'));
    expect(evenements[3]).toMatchObject({ numMatch: 29, complete: true });
    expect(JSON.stringify(evenements)).not.toContain('updatedBy');
  });

  it('un nouvel abonné SSE ne reçoit pas un événement de préparation en rejeu', async () => {
    stream.emit({
      type: 'matches',
      diff: { changed: false, added: [], updated: [], removed: [] },
      matches: [],
      timestamp: 1,
    });
    await appel('PATCH', 29, { sub: 'uid-tdm', body: { equipe1Appelee: true } });

    const recus: any[] = [];
    const sub = stream.observe({ replayLast: true }).subscribe((e) => recus.push(e));
    sub.unsubscribe();

    expect(recus.map((e) => e.type)).toEqual(['matches']);
  });

  it('annuler un appel', async () => {
    await appel('PATCH', 29, { sub: 'uid-tdm', body: { equipe1Appelee: true } });
    const res = await appel('PATCH', 29, { sub: 'uid-tdm', body: { equipe1Appelee: false } });

    expect(res.body.equipe1.appeleeAt).toBeNull();
  });

  it('place non résolue : connue=false et appel refusé (422) — critère 2', async () => {
    const lecture = await appel('GET', 31, { sub: 'uid-tdm' });
    expect(lecture.body.equipe2.connue).toBe(false);

    const res = await appel('PATCH', 31, { sub: 'uid-tdm', body: { equipe2Appelee: true } });
    expect(res.status).toBe(422);
    expect(preparations.has(31)).toBe(false);
  });

  it('409 une fois le match démarré', async () => {
    etats.set(29, MatchLiveEtat.EN_COURS);

    const res = await appel('PATCH', 29, { sub: 'uid-tdm', body: { arbitresPresents: true } });

    expect(res.status).toBe(409);
  });

  it('toujours modifiable une fois le match ouvert (ANNONCE)', async () => {
    etats.set(29, MatchLiveEtat.ANNONCE);

    const res = await appel('PATCH', 29, { sub: 'uid-tdm', body: { arbitresPresents: true } });

    expect(res.status).toBe(200);
  });

  it('404 sur un N° inconnu', async () => {
    expect((await appel('GET', 999, { sub: 'uid-tdm' })).status).toBe(404);
    expect(
      (await appel('PATCH', 999, { sub: 'uid-tdm', body: { feuillesVerifiees: true } })).status,
    ).toBe(404);
  });

  it.each([
    ['corps vide', {}],
    ['valeur non booléenne', { equipe1Appelee: 'oui' }],
    ['champ inconnu (forbidNonWhitelisted)', { updatedBy: 1 }],
  ])('400 : %s', async (_cas, body) => {
    const res = await appel('PATCH', 29, { sub: 'uid-tdm', body });
    expect(res.status).toBe(400);
    expect(preparations.size).toBe(0);
  });

  it('400 sur un N° non numérique', async () => {
    expect((await appel('GET', 'abc', { sub: 'uid-tdm' })).status).toBe(400);
  });
});
