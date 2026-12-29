import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@/auth/auth.guard';
import { AuthPrismaService } from '@/auth/auth-prisma.service';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { NotifierBut } from '@/notifications/domain/notifier-but';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { TableDeMarqueController } from '@/table-de-marque/infrastructure/http/table-de-marque.controller';
import { AnnoncerMatchUseCase } from '@/table-de-marque/application/use-cases/annoncer-match.usecase';
import { DemarrerMatchUseCase } from '@/table-de-marque/application/use-cases/demarrer-match.usecase';
import { PauserMatchUseCase } from '@/table-de-marque/application/use-cases/pauser-match.usecase';
import { TerminerMatchUseCase } from '@/table-de-marque/application/use-cases/terminer-match.usecase';
import { EditerChronoUseCase } from '@/table-de-marque/application/use-cases/editer-chrono.usecase';
import { AjouterButUseCase } from '@/table-de-marque/application/use-cases/ajouter-but.usecase';
import { SupprimerButUseCase } from '@/table-de-marque/application/use-cases/supprimer-but.usecase';
import { AjouterPenaliteUseCase } from '@/table-de-marque/application/use-cases/ajouter-penalite.usecase';
import { SupprimerPenaliteUseCase } from '@/table-de-marque/application/use-cases/supprimer-penalite.usecase';
import { GetEffectifsMatchUseCase } from '@/table-de-marque/application/use-cases/get-effectifs-match.usecase';
import { GetMatchLiveUseCase } from '@/table-de-marque/application/use-cases/get-match-live.usecase';
import { ModifierButUseCase } from '@/table-de-marque/application/use-cases/modifier-but.usecase';
import { ModifierPenaliteUseCase } from '@/table-de-marque/application/use-cases/modifier-penalite.usecase';
import { GetReglesMatchUseCase } from '@/table-de-marque/application/use-cases/get-regles-match.usecase';
import { ReglesMatchService } from '@/table-de-marque/application/services/regles-match.service';
import { ControleSaisieService } from '@/table-de-marque/application/services/controle-saisie.service';
import { TRANSACTION_MATCH, type ContexteMatch } from '@/table-de-marque/domain/repositories/transaction-match';
import { MATCH_LIVE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-live.repository';
import { MATCH_BUT_REPOSITORY } from '@/table-de-marque/domain/repositories/match-but.repository';
import { MATCH_PENALITE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-penalite.repository';
import { MATCH_TYPE_PENALITE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-type-penalite.repository';
import { AGENDA_GLACE_REPOSITORY } from '@/table-de-marque/domain/repositories/agenda-glace.repository';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchBut } from '@/table-de-marque/domain/entities/match-but.entity';
import { MatchPenalite } from '@/table-de-marque/domain/entities/match-penalite.entity';
import { MatchTypePenalite } from '@/table-de-marque/domain/entities/match-type-penalite.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';

// docs/specs/tdm-saisie-ergonomique-et-controles.md — parcours HTTP sur le vrai routeur, le vrai
// AuthGuard, le ValidationPipe de main.ts et les vrais cas d'usage de saisie (ajout, correction,
// suppression, règles), avec les vrais ReglesMatchService / ControleSaisieService / MatchStreamService.
// Seuls les dépôts, la feuille de match et l'édition active sont en mémoire.

const SECRET = 'secret-de-test';

const UTILISATEURS: Record<string, { id: number; role: string }> = {
  'uid-tdm': { id: 11, role: 'TABLE_DE_MARQUE' },
  'uid-orga': { id: 12, role: 'ORGANISATEUR' },
  'uid-resp': { id: 13, role: 'RESPONSABLE_EQUIPE' },
};

/** Match 29 (poule) : Rennes (10, joueurs 101-103) contre Brest (20, joueurs 201-202). Match 40 : finale. */
const EFFECTIFS = {
  equipe1: {
    equipeId: 10,
    nom: 'Rennes',
    coachs: [],
    joueurs: [101, 102, 103].map((id, i) => ({ id, nom: `R${i}`, prenom: 'J', numero: 9 + i, poste: 'J' })),
  },
  equipe2: {
    equipeId: 20,
    nom: 'Brest',
    coachs: [],
    joueurs: [201, 202].map((id, i) => ({ id, nom: `B${i}`, prenom: 'J', numero: 4 + i, poste: 'J' })),
  },
};

describe('Saisie table de marque — HTTP (intégration)', () => {
  let app: INestApplication;
  let base: string;
  let jwt: JwtService;
  let stream: MatchStreamService;

  /** Notifications push des buts (ADR-010). */
  const signaler = jest.fn();
  const etats = new Map<number, MatchLiveEtat>();
  const buts = new Map<number, MatchBut>();
  const penalites = new Map<number, MatchPenalite>();
  /** Réglage de l'édition (match_types_penalite_edition) : mineure U11 = 60 s. */
  const dureesEdition = new Map<string, number>([['mineure', 60]]);
  let nextId = 1;

  const matchLive = (n: number) => {
    const etat = etats.get(n);
    if (!etat) return null;
    const s1 = [...buts.values()].filter((b) => b.numMatch === n && b.equipeId === 10).length;
    const s2 = [...buts.values()].filter((b) => b.numMatch === n && b.equipeId === 20).length;
    return new MatchLive(n, etat, 600, etat === MatchLiveEtat.EN_COURS, null, s1, s2, new Date(), new Date());
  };

  const token = (sub: string) => jwt.signAsync({ sub, email: `${sub}@x.fr` });

  async function appel(
    methode: 'GET' | 'POST' | 'PUT' | 'DELETE',
    chemin: string,
    opts: { sub?: string; body?: unknown } = {},
  ) {
    const headers: Record<string, string> = {};
    if (opts.sub) headers.Authorization = `Bearer ${await token(opts.sub)}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}/table-de-marque/matches/${chemin}`, {
      method: methode,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const texte = await res.text();
    return { status: res.status, body: texte ? JSON.parse(texte) : undefined };
  }

  const butValide = { equipeId: 10, buteurId: 101, assist1Id: 102, tempsJeuSecondes: 300 };

  beforeAll(async () => {
    process.env.JWT_SECRET ??= SECRET;
    const nonUtilise = { execute: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET })],
      controllers: [TableDeMarqueController],
      providers: [
        AuthGuard,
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
        {
          provide: TRANSACTION_MATCH,
          inject: [MATCH_LIVE_REPOSITORY, MATCH_BUT_REPOSITORY, MATCH_PENALITE_REPOSITORY],
          useFactory: (
            matchLiveRepo: ContexteMatch['matchLive'],
            butsRepo: ContexteMatch['buts'],
            penalitesRepo: ContexteMatch['penalites'],
          ) => ({
            executer: async (n: number, travail: (ctx: ContexteMatch) => Promise<unknown>) =>
              travail({
                live: await matchLiveRepo.findByNumMatch(n),
                matchLive: matchLiveRepo,
                buts: butsRepo,
                penalites: penalitesRepo,
                journal: { enregistrer: async () => undefined },
              }),
          }),
        },
        { provide: NotifierBut, useValue: { signaler } },
        // Vrais cas d'usage de la feature.
        AjouterButUseCase,
        ModifierButUseCase,
        SupprimerButUseCase,
        AjouterPenaliteUseCase,
        ModifierPenaliteUseCase,
        SupprimerPenaliteUseCase,
        GetReglesMatchUseCase,
        ReglesMatchService,
        ControleSaisieService,
        // Hors périmètre de ce test.
        { provide: AnnoncerMatchUseCase, useValue: nonUtilise },
        { provide: DemarrerMatchUseCase, useValue: nonUtilise },
        { provide: PauserMatchUseCase, useValue: nonUtilise },
        { provide: TerminerMatchUseCase, useValue: nonUtilise },
        { provide: EditerChronoUseCase, useValue: nonUtilise },
        { provide: GetMatchLiveUseCase, useValue: nonUtilise },
        { provide: GetEffectifsMatchUseCase, useValue: { execute: async () => EFFECTIFS } },
        {
          provide: EditionResolverService,
          useValue: {
            getEditionActive: async () => ({ id: 2027, dureeMatchPouleMin: 27, dureeMatchFinalMin: 33 }),
          },
        },
        {
          provide: AGENDA_GLACE_REPOSITORY,
          useValue: {
            findLignes: async () => [
              { type: 'match', numMatch: 29, phase: 'brassage' },
              { type: 'match', numMatch: 40, phase: 'finales' },
            ],
          },
        },
        {
          provide: MATCH_TYPE_PENALITE_REPOSITORY,
          useValue: {
            findAllPourEdition: async () => [
              new MatchTypePenalite('mineure', 'Mineure', dureesEdition.get('mineure') ?? 120, true),
              new MatchTypePenalite('majeure', 'Majeure', 300, true),
            ],
          },
        },
        {
          provide: MATCH_LIVE_REPOSITORY,
          useValue: {
            findByNumMatch: async (n: number) => matchLive(n),
            recomputeScore: async (n: number) => matchLive(n),
          },
        },
        {
          provide: MATCH_BUT_REPOSITORY,
          useValue: {
            findById: async (id: number) => buts.get(id) ?? null,
            create: async (p: Omit<MatchBut, 'id' | 'createdAt'>) => {
              const b = new MatchBut(nextId++, p.numMatch, p.equipeId, p.buteurId, p.assist1Id, p.assist2Id, p.tempsJeuSecondes, new Date());
              buts.set(b.id, b);
              return b;
            },
            update: async (id: number, p: Omit<MatchBut, 'id' | 'numMatch' | 'createdAt'>) => {
              const ancien = buts.get(id)!;
              const b = new MatchBut(id, ancien.numMatch, p.equipeId, p.buteurId, p.assist1Id, p.assist2Id, p.tempsJeuSecondes, ancien.createdAt);
              buts.set(id, b);
              return b;
            },
            delete: async (id: number) => {
              buts.delete(id);
            },
            findByNumMatch: async (n: number) => [...buts.values()].filter((b) => b.numMatch === n),
          },
        },
        {
          provide: MATCH_PENALITE_REPOSITORY,
          useValue: {
            findById: async (id: number) => penalites.get(id) ?? null,
            create: async (p: Omit<MatchPenalite, 'id' | 'createdAt'>) => {
              const x = new MatchPenalite(nextId++, p.numMatch, p.equipeId, p.joueurId, p.typePenaliteCode, p.dureeSecondes, p.tempsJeuDebut, new Date());
              penalites.set(x.id, x);
              return x;
            },
            update: async (id: number, p: Omit<MatchPenalite, 'id' | 'numMatch' | 'createdAt'>) => {
              const ancien = penalites.get(id)!;
              const x = new MatchPenalite(id, ancien.numMatch, p.equipeId, p.joueurId, p.typePenaliteCode, p.dureeSecondes, p.tempsJeuDebut, ancien.createdAt);
              penalites.set(id, x);
              return x;
            },
            delete: async (id: number) => {
              penalites.delete(id);
            },
            findByNumMatch: async (n: number) => [...penalites.values()].filter((p) => p.numMatch === n),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    jwt = moduleRef.get(JwtService);
    stream = moduleRef.get(MatchStreamService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    etats.clear();
    buts.clear();
    penalites.clear();
    signaler.mockClear();
    etats.set(29, MatchLiveEtat.EN_PAUSE);
    etats.set(40, MatchLiveEtat.EN_PAUSE);
    delete process.env.API_READ_ONLY;
  });

  function unBut(id = 500, numMatch = 29) {
    buts.set(id, new MatchBut(id, numMatch, 10, 101, null, null, 300, new Date()));
  }
  function unePenalite(id = 600, numMatch = 29) {
    penalites.set(id, new MatchPenalite(id, numMatch, 10, 101, 'mineure', 60, 200, new Date()));
  }

  describe('accès aux nouvelles routes (PUT buts, PUT pénalités, GET règles)', () => {
    const routes = [
      ['PUT', '29/buts/500', butValide],
      ['PUT', '29/penalites/600', { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', tempsJeuDebut: 100 }],
      ['GET', '29/regles', undefined],
    ] as const;

    it.each(routes)('%s %s sans token : 401', async (methode, chemin, body) => {
      unBut();
      unePenalite();
      expect((await appel(methode, chemin, { body })).status).toBe(401);
    });

    it.each(routes)('%s %s par un responsable d’équipe : 403, rien n’est modifié', async (methode, chemin, body) => {
      unBut();
      unePenalite();
      expect((await appel(methode, chemin, { sub: 'uid-resp', body })).status).toBe(403);
      expect(buts.get(500)?.buteurId).toBe(101);
    });

    it.each(['uid-tdm', 'uid-orga'])('autorisées pour %s', async (sub) => {
      unBut();
      unePenalite();
      for (const [methode, chemin, body] of routes) {
        expect((await appel(methode, chemin, { sub, body })).status).toBe(200);
      }
    });

    it('API en lecture seule : PUT refusé (403)', async () => {
      unBut();
      process.env.API_READ_ONLY = 'true';
      expect((await appel('PUT', '29/buts/500', { sub: 'uid-tdm', body: butValide })).status).toBe(403);
      expect(buts.get(500)?.assist1Id).toBeNull();
    });
  });

  it('notifications : un but ajouté est signalé, ni sa correction, ni sa suppression, ni un refus', async () => {
    const sub = 'uid-tdm';
    const refus = { ...butValide, buteurId: 999 };
    expect((await appel('POST', '29/buts', { sub, body: refus })).status).toBe(422);
    expect(signaler).not.toHaveBeenCalled();
    expect((await appel('POST', '29/buts', { sub, body: butValide })).status).toBe(201);
    const [id] = [...buts.keys()];
    expect((await appel('PUT', `29/buts/${id}`, { sub, body: { ...butValide, buteurId: 103 } })).status).toBe(200);
    expect((await appel('DELETE', `29/buts/${id}`, { sub })).status).toBeLessThan(300);
    expect(signaler.mock.calls).toEqual([[{ butId: id, numMatch: 29, ajouteAt: expect.any(Date) }]]);
  });

  describe('GET :n/regles', () => {
    it('poule : 27 min, durées de l’édition (mineure 60 s), bornes 30/1200/30', async () => {
      const { status, body } = await appel('GET', '29/regles', { sub: 'uid-tdm' });
      expect(status).toBe(200);
      expect(body).toEqual({
        numMatch: 29,
        tempsReglementaireSecondes: 1620,
        typesPenalite: [
          { code: 'mineure', libelle: 'Mineure', dureeSecondesDefaut: 60 },
          { code: 'majeure', libelle: 'Majeure', dureeSecondesDefaut: 300 },
        ],
        dureePenaliteMin: 30,
        dureePenaliteMax: 1200,
        dureePenalitePas: 30,
      });
    });

    it('finale : 33 min', async () => {
      const { body } = await appel('GET', '40/regles', { sub: 'uid-orga' });
      expect(body.tempsReglementaireSecondes).toBe(1980);
    });
  });

  // docs/specs/tdm-saisie-chrono-en-marche-et-couleurs-statut.md, critères 1 et 2.
  describe('saisie chrono en marche ou arrêté', () => {
    const penaliteValide = { equipeId: 10, joueurId: 102, typePenaliteCode: 'mineure', tempsJeuDebut: 100 };
    const ROUTES = [
      ['POST', '29/buts', butValide, 201, { buts: 2, penalites: 1, score1: 2 }],
      ['PUT', '29/buts/500', butValide, 200, { buts: 1, penalites: 1, score1: 1 }],
      ['DELETE', '29/buts/500', undefined, 200, { buts: 0, penalites: 1, score1: 0 }],
      ['POST', '29/penalites', penaliteValide, 201, { buts: 1, penalites: 2, score1: 1 }],
      ['PUT', '29/penalites/600', penaliteValide, 200, { buts: 1, penalites: 1, score1: 1 }],
      ['DELETE', '29/penalites/600', undefined, 200, { buts: 1, penalites: 0, score1: 1 }],
    ] as const;

    it.each(ROUTES)(
      'critère 1 : %s %s en EN_COURS acceptée, score recalculé, chrono toujours en marche',
      async (methode, chemin, body, statut, attendu) => {
        unBut();
        unePenalite();
        etats.set(29, MatchLiveEtat.EN_COURS);
        const emis: any[] = [];
        const abo = stream.observe().subscribe((e) => emis.push(e));
        const res = await appel(methode, chemin, { sub: 'uid-tdm', body });
        abo.unsubscribe();

        expect(res.status).toBe(statut);
        expect(buts.size).toBe(attendu.buts);
        expect(penalites.size).toBe(attendu.penalites);
        // Diffusé à tous les postes : même état, chrono et temps écoulé intacts.
        expect(emis).toEqual([
          expect.objectContaining({
            type: 'match-live',
            numMatch: 29,
            etat: 'EN_COURS',
            chronoEnCours: true,
            tempsEcouleSecondes: 600,
            score1: attendu.score1,
          }),
        ]);
      },
    );

    it.each(
      [MatchLiveEtat.ANNONCE, MatchLiveEtat.VALIDE].flatMap((etat) =>
        ROUTES.map(([methode, chemin, body]) => [methode, chemin, etat, body] as const),
      ),
    )('critère 2 : %s %s en %s refusée (409), journal intact', async (methode, chemin, etat, body) => {
      unBut();
      unePenalite();
      etats.set(29, etat);
      const res = await appel(methode, chemin, { sub: 'uid-tdm', body });
      expect(res.status).toBe(409);
      expect(res.body.message).toContain(etat);
      expect([buts.size, penalites.size]).toEqual([1, 1]);
      expect(buts.get(500)?.assist1Id).toBeNull();
      expect(penalites.get(600)?.joueurId).toBe(101);
    });

    it('POST but en EN_PAUSE : 201, score recalculé depuis le journal', async () => {
      const res = await appel('POST', '29/buts', { sub: 'uid-tdm', body: butValide });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ numMatch: 29, score1Cache: 1, score2Cache: 0 });
      expect(buts.size).toBe(1);
    });

    it('POST but en TERMINE (non validé) : 201', async () => {
      etats.set(29, MatchLiveEtat.TERMINE);
      expect((await appel('POST', '29/buts', { sub: 'uid-tdm', body: butValide })).status).toBe(201);
    });

    it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE])('POST but en %s : 409', async (etat) => {
      etats.set(29, etat);
      expect((await appel('POST', '29/buts', { sub: 'uid-tdm', body: butValide })).status).toBe(409);
    });

    it('match sans match_live : 404', async () => {
      expect((await appel('POST', '77/buts', { sub: 'uid-tdm', body: butValide })).status).toBe(404);
    });
  });

  describe('critère 2 : pénalité mineure sans durée', () => {
    it('édition U11 (mineure = 60 s) : créée à 60 s', async () => {
      const res = await appel('POST', '29/penalites', {
        sub: 'uid-tdm',
        body: { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', tempsJeuDebut: 100 },
      });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ dureeSecondes: 60, typePenaliteCode: 'mineure' });
      expect([...penalites.values()][0].dureeSecondes).toBe(60);
    });

    it('durée libre 1,5 min (90 s) conservée', async () => {
      const res = await appel('POST', '29/penalites', {
        sub: 'uid-tdm',
        body: { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', dureeSecondes: 90, tempsJeuDebut: 100 },
      });
      expect(res.status).toBe(201);
      expect(res.body.dureeSecondes).toBe(90);
    });

    it.each([0, 45, 1230])('durée %i s : 422 DUREE_PENALITE_INVALIDE', async (dureeSecondes) => {
      const res = await appel('POST', '29/penalites', {
        sub: 'uid-tdm',
        body: { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', dureeSecondes, tempsJeuDebut: 100 },
      });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('DUREE_PENALITE_INVALIDE');
      expect(penalites.size).toBe(0);
    });

    it('ancien champ dureeMinutes refusé (400, forbidNonWhitelisted)', async () => {
      const res = await appel('POST', '29/penalites', {
        sub: 'uid-tdm',
        body: { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', dureeMinutes: 2, tempsJeuDebut: 100 },
      });
      expect(res.status).toBe(400);
    });
  });

  describe('critère 3 : correction d’un but', () => {
    it('PUT change le buteur, conserve l’id et émet match-live', async () => {
      unBut(500);
      const recus: any[] = [];
      const sub = stream.observe().subscribe((e) => recus.push(e));

      const res = await appel('PUT', '29/buts/500', {
        sub: 'uid-tdm',
        body: { equipeId: 10, buteurId: 103, assist1Id: 101, tempsJeuSecondes: 310 },
      });
      sub.unsubscribe();

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ numMatch: 29, score1Cache: 1, score2Cache: 0 });
      expect(buts.size).toBe(1);
      expect(buts.get(500)).toMatchObject({ id: 500, buteurId: 103, assist1Id: 101, tempsJeuSecondes: 310 });
      expect(recus.filter((e) => e.type === 'match-live')).toEqual([
        expect.objectContaining({ type: 'match-live', numMatch: 29, score1: 1, score2: 0 }),
      ]);
    });

    it('changer l’équipe du but recalcule le score', async () => {
      unBut(500);
      const res = await appel('PUT', '29/buts/500', {
        sub: 'uid-tdm',
        body: { equipeId: 20, buteurId: 201, tempsJeuSecondes: 300 },
      });
      expect(res.body).toMatchObject({ score1Cache: 0, score2Cache: 1 });
    });

    it('but d’un autre match : 404', async () => {
      unBut(500, 40);
      expect((await appel('PUT', '29/buts/500', { sub: 'uid-tdm', body: butValide })).status).toBe(404);
      expect((await appel('DELETE', '29/buts/500', { sub: 'uid-tdm' })).status).toBe(404);
      expect(buts.has(500)).toBe(true);
    });

    it('but inconnu : 404', async () => {
      expect((await appel('PUT', '29/buts/999', { sub: 'uid-tdm', body: butValide })).status).toBe(404);
    });

    it.each([
      ['passeur égal au buteur', { equipeId: 10, buteurId: 101, assist1Id: 101, tempsJeuSecondes: 300 }, 'PASSEUR_EGAL_BUTEUR'],
      ['passeurs identiques', { equipeId: 10, buteurId: 101, assist1Id: 102, assist2Id: 102, tempsJeuSecondes: 300 }, 'PASSEURS_IDENTIQUES'],
      ['buteur hors feuille', { equipeId: 10, buteurId: 201, tempsJeuSecondes: 300 }, 'JOUEUR_HORS_FEUILLE'],
      ['équipe hors match', { equipeId: 30, buteurId: 101, tempsJeuSecondes: 300 }, 'EQUIPE_HORS_MATCH'],
      ['après le temps réglementaire', { equipeId: 10, buteurId: 101, tempsJeuSecondes: 1621 }, 'APRES_TEMPS_REGLEMENTAIRE'],
    ])('PUT %s : 422 avec le code, but inchangé', async (_cas, body, code) => {
      unBut(500);
      const res = await appel('PUT', '29/buts/500', { sub: 'uid-tdm', body });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe(code);
      expect(buts.get(500)).toMatchObject({ buteurId: 101, tempsJeuSecondes: 300 });
    });

    it('temps égal au temps réglementaire accepté', async () => {
      unBut(500);
      const res = await appel('PUT', '29/buts/500', {
        sub: 'uid-tdm',
        body: { ...butValide, tempsJeuSecondes: 1620 },
      });
      expect(res.status).toBe(200);
    });

    it.each([
      ['temps négatif', { ...butValide, tempsJeuSecondes: -1 }],
      ['champ inconnu', { ...butValide, score: 3 }],
      ['buteur manquant', { equipeId: 10, tempsJeuSecondes: 10 }],
    ])('PUT %s : 400', async (_cas, body) => {
      unBut(500);
      expect((await appel('PUT', '29/buts/500', { sub: 'uid-tdm', body })).status).toBe(400);
    });

    it('temps 00:00 accepté (Min(0))', async () => {
      expect(
        (await appel('POST', '29/buts', { sub: 'uid-tdm', body: { ...butValide, tempsJeuSecondes: 0 } })).status,
      ).toBe(201);
    });

    it('id non numérique : 400', async () => {
      expect((await appel('PUT', '29/buts/abc', { sub: 'uid-tdm', body: butValide })).status).toBe(400);
    });
  });

  describe('correction et suppression d’une pénalité', () => {
    it('PUT conserve l’id, applique la durée par défaut si absente, émet match-live', async () => {
      penalites.set(600, new MatchPenalite(600, 29, 10, 101, 'majeure', 300, 200, new Date()));
      const recus: any[] = [];
      const sub = stream.observe().subscribe((e) => recus.push(e));

      const res = await appel('PUT', '29/penalites/600', {
        sub: 'uid-orga',
        body: { equipeId: 10, joueurId: 102, typePenaliteCode: 'mineure', tempsJeuDebut: 210 },
      });
      sub.unsubscribe();

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: 600, joueurId: 102, typePenaliteCode: 'mineure', dureeSecondes: 60 });
      expect(penalites.size).toBe(1);
      expect(recus.map((e) => e.type)).toContain('match-live');
    });

    it('PUT type inconnu : 422 TYPE_PENALITE_INCONNU', async () => {
      unePenalite(600);
      const res = await appel('PUT', '29/penalites/600', {
        sub: 'uid-tdm',
        body: { equipeId: 10, joueurId: 101, typePenaliteCode: 'inexistant', dureeSecondes: 60, tempsJeuDebut: 1 },
      });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('TYPE_PENALITE_INCONNU');
    });

    it('PUT joueur hors feuille : 422', async () => {
      unePenalite(600);
      const res = await appel('PUT', '29/penalites/600', {
        sub: 'uid-tdm',
        body: { equipeId: 20, joueurId: 101, typePenaliteCode: 'mineure', tempsJeuDebut: 1 },
      });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('JOUEUR_HORS_FEUILLE');
    });

    it('pénalité d’un autre match : 404 en PUT comme en DELETE', async () => {
      unePenalite(600, 40);
      const body = { equipeId: 10, joueurId: 101, typePenaliteCode: 'mineure', tempsJeuDebut: 1 };
      expect((await appel('PUT', '29/penalites/600', { sub: 'uid-tdm', body })).status).toBe(404);
      expect((await appel('DELETE', '29/penalites/600', { sub: 'uid-tdm' })).status).toBe(404);
      expect(penalites.has(600)).toBe(true);
    });

    it('DELETE en EN_PAUSE : supprime', async () => {
      unePenalite(600);
      expect((await appel('DELETE', '29/penalites/600', { sub: 'uid-tdm' })).status).toBe(200);
      expect(penalites.size).toBe(0);
    });
  });

  it('parcours : saisir, corriger, supprimer un but — score toujours issu du journal', async () => {
    const a = await appel('POST', '29/buts', { sub: 'uid-tdm', body: butValide });
    expect(a.body).toMatchObject({ score1Cache: 1, score2Cache: 0 });
    const [id] = [...buts.keys()];

    const b = await appel('POST', '29/buts', {
      sub: 'uid-tdm',
      body: { equipeId: 20, buteurId: 201, tempsJeuSecondes: 400 },
    });
    expect(b.body).toMatchObject({ score1Cache: 1, score2Cache: 1 });

    const c = await appel('PUT', `29/buts/${id}`, {
      sub: 'uid-tdm',
      body: { equipeId: 20, buteurId: 202, tempsJeuSecondes: 300 },
    });
    expect(c.body).toMatchObject({ score1Cache: 0, score2Cache: 2 });
    expect(buts.get(id)?.buteurId).toBe(202);

    const d = await appel('DELETE', `29/buts/${id}`, { sub: 'uid-tdm' });
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({ score1Cache: 0, score2Cache: 1 });
  });
});
