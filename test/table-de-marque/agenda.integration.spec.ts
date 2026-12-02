import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@/auth/auth.guard';
import { AuthPrismaService } from '@/auth/auth-prisma.service';
import { TableDeMarqueAgendaController } from '@/table-de-marque/infrastructure/http/table-de-marque-agenda.controller';
import { GetAgendaGlaceUseCase } from '@/table-de-marque/application/use-cases/get-agenda-glace.usecase';
import { AGENDA_GLACE_REPOSITORY } from '@/table-de-marque/domain/repositories/agenda-glace.repository';
import { MATCH_LIVE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-live.repository';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import {
  ligneMatch,
  ligneSurfacage,
} from '@/table-de-marque/application/use-cases/__fixtures__/agenda-glace.fixtures';

// docs/specs/tdm-ecran-operateur-modes-et-fil-de-glace.md — route opérateur de l'agenda,
// sur le vrai routeur, le vrai AuthGuard et le vrai use case. Repositories en mémoire.

const SECRET = 'secret-de-test';
const ROLES: Record<string, string> = {
  'uid-tdm': 'TABLE_DE_MARQUE',
  'uid-orga': 'ORGANISATEUR',
  'uid-resp': 'RESPONSABLE_EQUIPE',
};

describe('GET /table-de-marque/agenda (intégration)', () => {
  let app: INestApplication;
  let base: string;
  let jwt: JwtService;

  async function get(sub?: string) {
    const headers: Record<string, string> = {};
    if (sub) headers.Authorization = `Bearer ${await jwt.signAsync({ sub, email: 'a@b.fr' })}`;
    const res = await fetch(`${base}/table-de-marque/agenda`, { headers });
    return { status: res.status, body: await res.json() };
  }

  beforeAll(async () => {
    process.env.JWT_SECRET ??= SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET })],
      controllers: [TableDeMarqueAgendaController],
      providers: [
        AuthGuard,
        { provide: APP_GUARD, useExisting: AuthGuard },
        {
          provide: AuthPrismaService,
          useValue: {
            inscUtilisateur: {
              findUnique: async ({ where }: { where: { providerUid: string } }) =>
                ROLES[where.providerUid]
                  ? { id: 1, providerUid: where.providerUid, email: 'a@b.fr', displayName: null, pseudo: null, role: ROLES[where.providerUid] }
                  : null,
            },
          },
        },
        GetAgendaGlaceUseCase,
        {
          provide: AGENDA_GLACE_REPOSITORY,
          useValue: {
            findLignes: async () => [
              ligneMatch(28, '09:21', { etatTaMatchs: 'x', score1: 3, score2: 1 }),
              ligneSurfacage(1029, '09:48'),
              ligneMatch(29, '10:08'),
            ],
          },
        },
        {
          provide: MATCH_LIVE_REPOSITORY,
          useValue: {
            findAll: async () => [
              new MatchLive(29, MatchLiveEtat.EN_COURS, 300, true, new Date(), 2, 1, new Date(), new Date()),
            ],
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    jwt = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('401 sans token', async () => {
    expect((await get()).status).toBe(401);
  });

  it('403 pour un responsable d’équipe', async () => {
    expect((await get('uid-resp')).status).toBe(403);
  });

  it.each(['uid-tdm', 'uid-orga'])('200 pour %s, avec matchs, surfaçage et état live', async (sub) => {
    const { status, body } = await get(sub);

    expect(status).toBe(200);
    expect(body).toEqual([
      expect.objectContaining({ type: 'match', numMatch: 28, resultatAcquis: true, score1: 3, score2: 1 }),
      { type: 'surfacage', numLigne: 1029, debut: '2027-05-22T09:48:00+02:00', jour: 'J1', surface: 'GG' },
      expect.objectContaining({ type: 'match', numMatch: 29, etat: 'EN_COURS', resultatAcquis: false, score1: 2, score2: 1 }),
    ]);
  });
});
