import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuthGuard } from '@/auth/auth.guard';
import { AuthPrismaService } from '@/auth/auth-prisma.service';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { Equipe, PouleClassement } from '@/domain/equipe/entities/equipe.entity';
import { EQUIPE_REPOSITORY } from '@/domain/equipe/repositories/equipe.repository';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { PLANNING_MATCH_SLOT_REPOSITORY } from '@/planning/domain/repositories/planning-match-slot.repository';
import { PLANNING_MATCH_WRITER } from '@/planning/domain/repositories/planning-match-writer.repository';
import { PlanningPlaceholderResolverService } from '@/planning/application/services/planning-placeholder-resolver.service';
import { PlanningPrismaService } from '@/planning/infrastructure/persistence/planning-prisma.service';
import { ReglesMatchService } from '@/table-de-marque/application/services/regles-match.service';
import { ControleSaisieService } from '@/table-de-marque/application/services/controle-saisie.service';
import { ControleJournalService } from '@/table-de-marque/application/services/controle-journal.service';
import { GetEffectifsMatchUseCase } from '@/table-de-marque/application/use-cases/get-effectifs-match.usecase';
import { AGENDA_GLACE_REPOSITORY } from '@/table-de-marque/domain/repositories/agenda-glace.repository';
import { MATCH_LIVE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-live.repository';
import { MATCH_BUT_REPOSITORY } from '@/table-de-marque/domain/repositories/match-but.repository';
import { MATCH_PENALITE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-penalite.repository';
import { MATCH_TYPE_PENALITE_REPOSITORY } from '@/table-de-marque/domain/repositories/match-type-penalite.repository';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchBut } from '@/table-de-marque/domain/entities/match-but.entity';
import { MatchTypePenalite } from '@/table-de-marque/domain/entities/match-type-penalite.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { TableDeMarqueValidationController } from '@/table-de-marque/validation/infrastructure/table-de-marque-validation.controller';
import { EnvoiWebhookService } from '@/evenements/application/envoi-webhook.service';
import { JournalEvenementsFactory } from '@/evenements/infrastructure/journal-evenements.factory';
import { ResultatTransactionRepository } from '@/table-de-marque/validation/infrastructure/resultat-transaction.repository';
import { DependancesResultatService } from '@/table-de-marque/validation/application/services/dependances-resultat.service';
import { ImpactResultatService } from '@/table-de-marque/validation/application/services/impact-resultat.service';
import { GetValidationUseCase } from '@/table-de-marque/validation/application/use-cases/get-validation.usecase';
import { ValiderResultatUseCase } from '@/table-de-marque/validation/application/use-cases/valider-resultat.usecase';
import { RouvrirResultatUseCase } from '@/table-de-marque/validation/application/use-cases/rouvrir-resultat.usecase';
import {
  construireAgenda2027,
  EDITION_ID,
  LigneTaMatch,
  POULES,
  scorePoule,
  SlotFixture,
  TOUTES_EQUIPES,
} from '../fixtures/agenda-2027-slots.fixture';

// docs/specs/tdm-validation-resultat-et-impact.md §4 — critères 1 à 4, sur le vrai routeur, le vrai
// AuthGuard, le ValidationPipe de main.ts, les vrais cas d'usage (valider, rouvrir, état de
// validation), le vrai resolver de places, la vraie ResultatTransactionRepository (sur un client
// Prisma simulé, avec rollback) et le vrai MatchStreamService. Dépôts et classement en mémoire.

const SECRET = 'secret-de-test';
const UTILISATEURS: Record<string, { id: number; role: string }> = {
  'uid-tdm': { id: 11, role: 'TABLE_DE_MARQUE' },
  'uid-orga': { id: 12, role: 'ORGANISATEUR' },
  'uid-resp': { id: 13, role: 'RESPONSABLE_EQUIPE' },
};

type LiveRow = {
  numMatch: number;
  etat: MatchLiveEtat;
  score1Cache: number;
  score2Cache: number;
  valideParInitiales: string | null;
  valideAt: Date | null;
  vainqueurTabEquipeId: number | null;
};
type SlotRow = SlotFixture & {
  resolu: boolean;
  equipeIdResolu: number | null;
  equipeNomResolu: string | null;
  resoluAt: Date | null;
  resoluManuellement: boolean;
};
type AuditRow = {
  id: number;
  numMatch: number;
  action: 'VALIDER' | 'ROUVRIR';
  utilisateurId: number | null;
  initiales: string | null;
  motif: string | null;
  score1: number;
  score2: number;
  vainqueurTabEquipeId: number | null;
  createdAt: Date;
};

type Etat = {
  ta: Map<number, LigneTaMatch>;
  live: Map<number, LiveRow>;
  slots: Map<number, SlotRow>;
  audit: AuditRow[];
  buts: Map<number, MatchBut>;
};

describe('Validation du résultat — HTTP (intégration, fixture agenda 2027)', () => {
  let app: INestApplication;
  let base: string;
  let jwt: JwtService;
  let stream: MatchStreamService;
  let evenements: any[];
  let etat: Etat;
  /** Échec simulé dans la transaction (après les premières écritures) : rollback attendu. */
  let echecTransaction: string | null = null;

  // ---------- Modèle en mémoire ----------

  const versLive = (r: LiveRow) =>
    new MatchLive(
      r.numMatch,
      r.etat,
      1620,
      false,
      null,
      r.score1Cache,
      r.score2Cache,
      new Date(),
      new Date(),
      r.valideAt && r.valideParInitiales
        ? { initiales: r.valideParInitiales, valideAt: r.valideAt, vainqueurTabEquipeId: r.vainqueurTabEquipeId }
        : null,
    );
  const versSlot = (s: SlotRow) =>
    new PlanningMatchSlot(
      s.id, EDITION_ID, s.numMatch, s.cote, s.ref, s.libellePlaceholder, s.numMatchSource, s.pouleCode,
      s.rangPoule, s.resolu, s.equipeIdResolu, s.equipeNomResolu, s.resoluAt, s.resoluManuellement, s.role,
    );

  function setLive(numMatch: number, e: MatchLiveEtat, s1 = 0, s2 = 0) {
    etat.live.set(numMatch, {
      numMatch, etat: e, score1Cache: s1, score2Cache: s2,
      valideParInitiales: e === MatchLiveEtat.VALIDE ? 'XX' : null,
      valideAt: e === MatchLiveEtat.VALIDE ? new Date() : null,
      vainqueurTabEquipeId: null,
    });
  }

  /** Classement calculé sur les seuls matchs VALIDE (comme ClassementInterneEquipeRepository). */
  function classement(pouleCode: string): PouleClassement | null {
    const equipes = POULES[pouleCode];
    if (!equipes) return null;
    const stats = new Map(equipes.map((e) => [e.id, { j: 0, v: 0, n: 0, d: 0, pts: 0, bp: 0, bc: 0 }]));
    for (const m of etat.ta.values()) {
      if (m.pouleCode !== pouleCode || m.jour !== 'J1') continue;
      const l = etat.live.get(m.numMatch);
      if (!l || l.etat !== MatchLiveEtat.VALIDE) continue;
      const a = stats.get(m.equipeId1!)!;
      const b = stats.get(m.equipeId2!)!;
      a.j++; b.j++;
      a.bp += l.score1Cache; a.bc += l.score2Cache; b.bp += l.score2Cache; b.bc += l.score1Cache;
      if (l.score1Cache > l.score2Cache) { a.v++; a.pts += 2; b.d++; }
      else if (l.score1Cache < l.score2Cache) { b.v++; b.pts += 2; a.d++; }
      else { a.n++; b.n++; a.pts++; b.pts++; }
    }
    const tri = [...equipes].sort((x, y) => {
      const sx = stats.get(x.id)!; const sy = stats.get(y.id)!;
      return sy.pts - sx.pts || (sy.bp - sy.bc) - (sx.bp - sx.bc);
    });
    const cle = (id: number) => { const s = stats.get(id)!; return `${s.pts}/${s.bp - s.bc}`; };
    return {
      pouleCode,
      pouleName: `Poule ${pouleCode}`,
      equipes: tri.map((e, i) => {
        const s = stats.get(e.id)!;
        const rang = tri.findIndex((x) => cle(x.id) === cle(e.id)) + 1;
        void i;
        return new Equipe(e.nom, e.nom, null, pouleCode, `Poule ${pouleCode}`, rang, s.j, s.v, s.n, s.d, s.pts, s.bp, s.bc, s.bp - s.bc);
      }),
    };
  }

  // Client Prisma simulé : $transaction avec rollback (instantané des tables touchées).
  const prismaFake = {
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) => {
      const sauvegarde = {
        ta: new Map([...etat.ta].map(([k, v]) => [k, { ...v }])),
        live: new Map([...etat.live].map(([k, v]) => [k, { ...v }])),
        slots: new Map([...etat.slots].map(([k, v]) => [k, { ...v }])),
        audit: etat.audit.map((a) => ({ ...a })),
      };
      try {
        return await cb(prismaFake);
      } catch (err) {
        Object.assign(etat, sauvegarde);
        throw err;
      }
    },
    matchLive: {
      updateMany: async ({ where, data }: { where: { numMatch: number; etat: string }; data: Partial<LiveRow> }) => {
        const r = etat.live.get(where.numMatch);
        if (!r || r.etat !== where.etat) return { count: 0 };
        Object.assign(r, data);
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { numMatch: number } }) => {
        const r = etat.live.get(where.numMatch);
        if (!r) throw new Error('introuvable');
        return { ...r };
      },
      findUnique: async ({ where }: { where: { numMatch: number } }) => {
        const r = etat.live.get(where.numMatch);
        return r ? { ...r } : null;
      },
    },
    matchLiveAudit: {
      create: async ({ data }: { data: Omit<AuditRow, 'id' | 'createdAt'> }) => {
        const row: AuditRow = {
          initiales: null, motif: null, vainqueurTabEquipeId: null, utilisateurId: null,
          ...data, id: etat.audit.length + 1, createdAt: new Date(Date.now() + etat.audit.length),
        };
        etat.audit.push(row);
        return row;
      },
      findMany: async ({ where, take }: { where: { numMatch: number }; take: number }) =>
        etat.audit
          .filter((a) => a.numMatch === where.numMatch)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
          .slice(0, take),
    },
  };

  const writer = {
    ecrireMatchs: jest.fn(),
    resoudreSlot: async (n: number, cote: 1 | 2, id: number, nom: string) => {
      const m = etat.ta.get(n)!;
      if (cote === 1) { m.equipeId1 = id; m.equipe1Nom = nom; } else { m.equipeId2 = id; m.equipe2Nom = nom; }
    },
    ecrireResultat: async (n: number, s1: number, s2: number) => {
      if (echecTransaction) throw new Error(echecTransaction);
      Object.assign(etat.ta.get(n)!, { score1: s1, score2: s2, etat: 'x' });
    },
    effacerResultat: async (n: number) => {
      Object.assign(etat.ta.get(n)!, { score1: null, score2: null, etat: '' });
    },
    annulerSlot: async (n: number, cote: 1 | 2, libelle: string) => {
      const m = etat.ta.get(n)!;
      if (echecTransaction) throw new Error(echecTransaction);
      if (cote === 1) { m.equipeId1 = null; m.equipe1Nom = libelle; } else { m.equipeId2 = null; m.equipe2Nom = libelle; }
    },
    trouverEquipesMatch: async (n: number) => {
      const m = etat.ta.get(n);
      return m ? { equipeId1: m.equipeId1, equipeId2: m.equipeId2, equipe1Nom: m.equipe1Nom, equipe2Nom: m.equipe2Nom } : null;
    },
    trouverEquipeIdParNom: async (nom: string) => TOUTES_EQUIPES.find((e) => e.nom === nom)?.id ?? null,
    trouverEquipeNomParId: async (id: number) => TOUTES_EQUIPES.find((e) => e.id === id)?.nom ?? null,
  };

  const slotRepo = {
    createMany: jest.fn(),
    findAllByEdition: async () => [...etat.slots.values()].map(versSlot),
    findNonResolusParPoule: async (_e: number, p: string) =>
      [...etat.slots.values()].filter((s) => s.pouleCode === p && !s.resolu).map(versSlot),
    findByNumMatchSource: async (n: number) =>
      [...etat.slots.values()].filter((s) => s.numMatchSource === n && !s.resolu).map(versSlot),
    findTousParNumMatchSource: async (n: number) =>
      [...etat.slots.values()].filter((s) => s.numMatchSource === n).map(versSlot),
    findByPoule: async (_e: number, p: string) =>
      [...etat.slots.values()].filter((s) => s.pouleCode === p).map(versSlot),
    findById: async (id: number) => {
      const s = etat.slots.get(id);
      return s ? versSlot(s) : null;
    },
    marquerResolu: async (id: number, equipeId: number, nom: string, manuel: boolean) => {
      const s = etat.slots.get(id)!;
      Object.assign(s, { resolu: true, equipeIdResolu: equipeId, equipeNomResolu: nom, resoluAt: new Date(), resoluManuellement: manuel });
      return versSlot(s);
    },
    marquerNonResolu: async (id: number) => {
      Object.assign(etat.slots.get(id)!, { resolu: false, equipeIdResolu: null, equipeNomResolu: null, resoluAt: null, resoluManuellement: false });
    },
  };

  // ---------- HTTP ----------

  const token = (sub: string) => jwt.signAsync({ sub, email: `${sub}@x.fr` });

  async function appel(methode: 'GET' | 'POST', chemin: string, opts: { sub?: string; body?: unknown } = {}) {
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
  const valider = (n: number, body: unknown = { initiales: 'jd' }, sub = 'uid-tdm') =>
    appel('POST', `${n}/valider`, { sub, body });
  const rouvrir = (n: number, motif = 'Erreur de buteur', sub = 'uid-tdm') =>
    appel('POST', `${n}/rouvrir`, { sub, body: { motif } });

  const slotsDe = (n: number) => [...etat.slots.values()].filter((s) => s.numMatch === n);
  const slotsAttendus3136 = () => [31, 32, 33, 34, 35, 36].flatMap(slotsDe);

  /** Poule jouée, tous les matchs VALIDE sauf `sauf` (TERMINE, score saisi, à valider). */
  function jouerPoule(pouleCode: string, sauf: number[] = []) {
    for (const m of etat.ta.values()) {
      if (m.pouleCode !== pouleCode || m.jour !== 'J1') continue;
      const [s1, s2] = scorePoule(m);
      if (sauf.includes(m.numMatch)) {
        setLive(m.numMatch, MatchLiveEtat.TERMINE, s1, s2);
      } else {
        setLive(m.numMatch, MatchLiveEtat.VALIDE, s1, s2);
        Object.assign(m, { score1: s1, score2: s2, etat: 'x' });
      }
    }
  }

  beforeAll(async () => {
    process.env.JWT_SECRET ??= SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: SECRET })],
      controllers: [TableDeMarqueValidationController],
      providers: [
        AuthGuard,
        { provide: APP_GUARD, useExisting: AuthGuard },
        {
          provide: AuthPrismaService,
          useValue: {
            inscUtilisateur: {
              findUnique: async ({ where }: { where: { providerUid: string } }) => {
                const u = UTILISATEURS[where.providerUid];
                return u ? { ...u, providerUid: where.providerUid, email: 'x@x.fr', displayName: null, pseudo: null } : null;
              },
            },
          },
        },
        MatchStreamService,
        // Vrais services et cas d'usage.
        GetValidationUseCase,
        ValiderResultatUseCase,
        RouvrirResultatUseCase,
        DependancesResultatService,
        ImpactResultatService,
        ResultatTransactionRepository,
        { provide: JournalEvenementsFactory, useValue: { sur: () => ({ enregistrer: async () => undefined }) } },
        { provide: EnvoiWebhookService, useValue: { declencher: () => undefined } },
        PlanningPlaceholderResolverService,
        ReglesMatchService,
        ControleSaisieService,
        ControleJournalService,
        // En mémoire.
        { provide: PlanningPrismaService, useValue: prismaFake },
        { provide: PLANNING_MATCH_WRITER, useValue: writer },
        { provide: PLANNING_MATCH_SLOT_REPOSITORY, useValue: slotRepo },
        {
          provide: EQUIPE_REPOSITORY,
          useValue: {
            findClassementByPoule: async (code: string) => classement(code),
            findClassementByTeamName: async (nom: string) => {
              const e = TOUTES_EQUIPES.find((x) => x.nom === nom);
              return e ? classement(e.poule) : null;
            },
            findAllEquipes: async () => [],
            findEquipeById: async () => null,
          },
        },
        {
          provide: EditionResolverService,
          useValue: { getEditionActive: async () => ({ id: EDITION_ID, dureeMatchPouleMin: 27, dureeMatchFinalMin: 33 }) },
        },
        {
          provide: AGENDA_GLACE_REPOSITORY,
          useValue: {
            findLignes: async () =>
              [...etat.ta.values()].map((m) => ({
                type: 'match',
                numMatch: m.numMatch,
                debut: new Date('2027-05-15T08:00:00Z'),
                jour: m.jour,
                surface: 'GG',
                competitionType: '5v5',
                pouleCode: m.pouleCode,
                pouleName: m.pouleCode ? `Poule ${m.pouleCode}` : null,
                phase: m.phase,
                equipe1Nom: m.equipe1Nom,
                equipe2Nom: m.equipe2Nom,
                equipeId1: m.equipeId1,
                equipeId2: m.equipeId2,
                etatTaMatchs: m.etat,
                score1: m.score1,
                score2: m.score2,
              })),
          },
        },
        {
          provide: MATCH_TYPE_PENALITE_REPOSITORY,
          useValue: { findAllPourEdition: async () => [new MatchTypePenalite('mineure', 'Mineure', 120, true)] },
        },
        {
          provide: MATCH_LIVE_REPOSITORY,
          useValue: {
            findByNumMatch: async (n: number) => {
              const r = etat.live.get(n);
              return r ? versLive(r) : null;
            },
          },
        },
        {
          provide: MATCH_BUT_REPOSITORY,
          useValue: { findByNumMatch: async (n: number) => [...etat.buts.values()].filter((b) => b.numMatch === n) },
        },
        { provide: MATCH_PENALITE_REPOSITORY, useValue: { findByNumMatch: async () => [] } },
        {
          provide: GetEffectifsMatchUseCase,
          useValue: {
            execute: async (n: number) => {
              const m = etat.ta.get(n)!;
              const eq = (id: number | null, nom: string) => ({
                equipeId: id, nom, coachs: [],
                joueurs: [1, 2, 3].map((k) => ({ id: (id ?? 0) * 100 + k, nom: `J${k}`, prenom: 'P', numero: k, poste: 'J' })),
              });
              return { equipe1: eq(m.equipeId1, m.equipe1Nom), equipe2: eq(m.equipeId2, m.equipe2Nom) };
            },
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
    stream.observe().subscribe((e) => evenements.push(e));
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    const { matchs, slots } = construireAgenda2027();
    etat = {
      ta: new Map(matchs.map((m) => [m.numMatch, m])),
      live: new Map(),
      slots: new Map(
        slots.map((s) => [s.id, { ...s, resolu: false, equipeIdResolu: null, equipeNomResolu: null, resoluAt: null, resoluManuellement: false }]),
      ),
      audit: [],
      buts: new Map(),
    };
    evenements = [];
    echecTransaction = null;
    delete process.env.API_READ_ONLY;
  });

  // ---------- Accès ----------

  describe('accès aux 3 routes (privées)', () => {
    const routes = [
      ['GET', '29/validation', undefined],
      ['POST', '29/valider', { initiales: 'JD' }],
      ['POST', '29/rouvrir', { motif: 'Erreur de saisie' }],
    ] as const;

    it.each(routes)('%s %s : 401 sans jeton', async (m, chemin, body) => {
      jouerPoule('A', [29]);
      expect((await appel(m, chemin, { body })).status).toBe(401);
    });

    it.each(routes)('%s %s : 403 pour RESPONSABLE_EQUIPE', async (m, chemin, body) => {
      jouerPoule('A', [29]);
      expect((await appel(m, chemin, { sub: 'uid-resp', body })).status).toBe(403);
    });

    it('TABLE_DE_MARQUE et ORGANISATEUR : accès accordé', async () => {
      jouerPoule('A', [29]);
      expect((await appel('GET', '29/validation', { sub: 'uid-tdm' })).status).toBe(200);
      expect((await appel('GET', '29/validation', { sub: 'uid-orga' })).status).toBe(200);
      expect((await valider(29, { initiales: 'JD' }, 'uid-orga')).status).toBe(201);
    });

    it('API_READ_ONLY : écritures refusées (403), lecture autorisée', async () => {
      jouerPoule('A', [29]);
      process.env.API_READ_ONLY = 'true';
      expect((await valider(29)).status).toBe(403);
      expect((await appel('GET', '29/validation', { sub: 'uid-tdm' })).status).toBe(200);
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.TERMINE);
    });
  });

  // ---------- Critère 1 ----------

  describe('critère 1 : valider le N°29, dernier match de Poule A, Poule B complète', () => {
    beforeEach(async () => {
      jouerPoule('B', [30]);
      jouerPoule('A', [29]);
      // La Poule B se complète en validant son dernier match (N°30) : ses places sont attribuées.
      expect((await valider(30)).status).toBe(201);
      evenements = [];
    });

    it('les N°31 à 36 reçoivent leurs équipes, les N°37 et 38 restent en attente', async () => {
      const r = await valider(29);

      expect(r.status).toBe(201);
      expect(r.body.matchLive).toMatchObject({ numMatch: 29, etat: 'VALIDE', validation: { initiales: 'JD' } });
      for (const s of slotsAttendus3136()) expect(s.resolu).toBe(true);
      for (const n of [37, 38]) for (const s of slotsDe(n)) expect(s.resolu).toBe(false);

      // Rangs attendus : ordre de déclaration (l'équipe déclarée la première gagne toujours).
      expect(etat.ta.get(31)).toMatchObject({ equipe1Nom: 'Rennes', equipeId1: 1, equipe2Nom: 'Laval', equipeId2: 8 });
      expect(etat.ta.get(36)).toMatchObject({ equipe1Nom: 'Cholet', equipe2Nom: 'Quimper' });
      expect(etat.ta.get(37)).toMatchObject({ equipeId1: null, equipe1Nom: '1er Poule C' });
    });

    it("TA_MATCHS reçoit le score du journal et ETAT='x' ; l'audit VALIDER est écrit", async () => {
      await valider(29, { initiales: ' jd ' });

      expect(etat.ta.get(29)).toMatchObject({ score1: 3, score2: 1, etat: 'x' });
      expect(etat.audit.filter((a) => a.numMatch === 29)).toEqual([
        expect.objectContaining({ action: 'VALIDER', utilisateurId: 11, initiales: 'JD', score1: 3, score2: 1, motif: null }),
      ]);
    });

    it("impact : classement avant/après de la Poule A et places attribuées par cette validation", async () => {
      const { body } = await valider(29);
      const impact = body.impact;

      expect(impact).toMatchObject({ numMatch: 29, pouleCode: 'A', erreurResolution: null });
      expect(impact.classement).toHaveLength(6);
      expect(impact.classement.map((l: any) => l.rangApres)).toEqual([1, 2, 3, 4, 5, 6]);
      // N°29 = Lorient – Quimper : avant, les deux sont à égalité (rang 5 partagé).
      const lorient = impact.classement.find((l: any) => l.equipeNom === 'Lorient');
      const quimper = impact.classement.find((l: any) => l.equipeNom === 'Quimper');
      expect(lorient).toMatchObject({ rangAvant: 5, rangApres: 5, variation: 'stable', joues: 5 });
      expect(quimper).toMatchObject({ rangAvant: 5, rangApres: 6, variation: 'descend' });

      // Places : les 6 places de la Poule A (côté A des N°31 à 36), pas celles déjà attribuées de B.
      expect(impact.placesAttribuees).toHaveLength(6);
      expect(impact.placesAttribuees.every((p: any) => p.equipeNom !== null)).toBe(true);
      expect(impact.placesAttribuees).toContainEqual(
        expect.objectContaining({ numMatch: 31, cote: 1, libellePlaceholder: '1er Poule A', equipeNom: 'Rennes' }),
      );
      expect(impact.placesEnAttente).toEqual([]);
    });

    it("SSE : match-live VALIDE puis resultat-match, sans initiales ni utilisateur", async () => {
      await valider(29);

      const types = evenements.map((e) => e.type);
      expect(types).toEqual(['match-live', 'resultat-match']);
      expect(evenements[0]).toMatchObject({ numMatch: 29, etat: 'VALIDE' });
      expect(evenements[1]).toMatchObject({ type: 'resultat-match', numMatch: 29, action: 'VALIDER', pouleCode: 'A' });
      expect(evenements[1].matchsModifies.sort()).toEqual([31, 32, 33, 34, 35, 36]);
      const json = JSON.stringify(evenements);
      expect(json).not.toMatch(/"JD"|initiales|utilisateur|motif/);
    });

    it("double validation (autre poste) : 409 « déjà validé », rien n'est réécrit", async () => {
      await valider(29);
      const audits = etat.audit.length;

      const r = await valider(29);

      expect(r.status).toBe(409);
      expect(r.body.message).toMatch(/déjà validé/);
      expect(etat.audit).toHaveLength(audits);
    });
  });

  // ---------- Critère 2 ----------

  describe('critère 2 : poule incomplète', () => {
    it("valider un match de poule alors que la poule n'est pas complète : aucune place résolue", async () => {
      jouerPoule('A', [28, 29]); // N°28 seulement TERMINE : poule incomplète après validation du N°29.

      const r = await valider(29);

      expect(r.status).toBe(201);
      expect([...etat.slots.values()].some((s) => s.resolu)).toBe(false);
      expect(r.body.impact.placesAttribuees).toEqual([]);
      expect(r.body.impact.placesEnAttente).toHaveLength(6);
      expect(r.body.impact.classement).toHaveLength(6);
      expect(evenements.find((e) => e.type === 'resultat-match').matchsModifies).toEqual([]);
    });

    it('un match TERMINE non validé ne compte pas dans le classement', async () => {
      jouerPoule('A', [29]);
      // Le N°29 (Lorient – Quimper) est TERMINE, score saisi : pas encore compté.
      expect(classement('A')!.equipes.find((e) => e.name === 'Lorient')!.joues).toBe(4);

      const r = await valider(29);
      const lorient = r.body.impact.classement.find((l: any) => l.equipeNom === 'Lorient');
      expect(lorient.joues).toBe(5);
    });
  });

  // ---------- Critère 3 ----------

  describe('critère 3 : demi-finale à égalité, tirs au but', () => {
    beforeEach(() => setLive(41, MatchLiveEtat.TERMINE, 2, 2));

    it('2–2 sans vainqueur aux tirs au but : 400 avec un message explicite, rien n’est validé', async () => {
      const r = await valider(41);

      expect(r.status).toBe(400);
      expect(r.body.message).toBe('Match à élimination à égalité (2–2) : indique le vainqueur aux tirs au but.');
      expect(etat.live.get(41)!.etat).toBe(MatchLiveEtat.TERMINE);
      expect(etat.audit).toEqual([]);
    });

    it('2–2 avec vainqueur aux tirs au but : VAINQUEUR = équipe désignée, PERDANT = l’autre', async () => {
      const r = await valider(41, { initiales: 'AB', vainqueurTabEquipeId: 7 }); // Angers (côté 2)

      expect(r.status).toBe(201);
      expect(r.body.matchLive.validation).toMatchObject({ vainqueurTabEquipeId: 7 });
      expect(etat.ta.get(43)).toMatchObject({ equipeId1: 7, equipe1Nom: 'Angers' });
      expect(etat.ta.get(42)).toMatchObject({ equipeId1: 1, equipe1Nom: 'Rennes' });
      expect(etat.audit[0]).toMatchObject({ action: 'VALIDER', vainqueurTabEquipeId: 7, score1: 2, score2: 2 });
      expect(r.body.impact).toMatchObject({ pouleCode: null, classement: [] });
      expect(r.body.impact.placesAttribuees.map((p: any) => p.numMatch).sort()).toEqual([42, 43]);
    });

    it('vainqueur aux tirs au but étranger au match : 400', async () => {
      const r = await valider(41, { initiales: 'AB', vainqueurTabEquipeId: 3 });
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/une des deux équipes/);
    });

    it('tirs au but sur un score non nul : 400', async () => {
      setLive(41, MatchLiveEtat.TERMINE, 3, 2);
      const r = await valider(41, { initiales: 'AB', vainqueurTabEquipeId: 1 });
      expect(r.status).toBe(400);
      expect(r.body.message).toBe('Tirs au but seulement pour un match à élimination terminé à égalité.');
    });

    it('finale sans aval (phase finales, hors poule) : tirs au but exigés aussi', async () => {
      setLive(44, MatchLiveEtat.TERMINE, 1, 1);
      expect((await valider(44)).status).toBe(400);
      expect((await appel('GET', '44/validation', { sub: 'uid-tdm' })).body).toMatchObject({ aElimination: true, tabRequis: true });
    });

    it('carré J3 (avec poule) : égalité admise sans tirs au but, et tirs au but refusés', async () => {
      setLive(45, MatchLiveEtat.TERMINE, 2, 2);
      expect((await valider(45, { initiales: 'AB', vainqueurTabEquipeId: 4 })).status).toBe(400);
      expect((await valider(45)).status).toBe(201);
    });

    it('match de poule à égalité : validé sans tirs au but', async () => {
      jouerPoule('A', [29]);
      setLive(29, MatchLiveEtat.TERMINE, 2, 2);
      expect((await appel('GET', '29/validation', { sub: 'uid-tdm' })).body).toMatchObject({ aElimination: false, tabRequis: false });
      expect((await valider(29)).status).toBe(201);
    });
  });

  // ---------- Critère 4 ----------

  describe('critère 4 : rouvrir le N°29', () => {
    beforeEach(async () => {
      jouerPoule('B', [30]);
      jouerPoule('A', [29]);
      await valider(30);
      expect((await valider(29)).status).toBe(201);
      evenements = [];
    });

    it('N°33 EN_COURS : 409 RESULTAT_UTILISE, rien ne change', async () => {
      setLive(33, MatchLiveEtat.EN_COURS, 1, 0);

      const r = await rouvrir(29);

      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({
        code: 'RESULTAT_UTILISE',
        message: "Le N°33 a déjà commencé : la correction se fait depuis l'administration, par un organisateur.",
        matchsBloquants: [{ numMatch: 33, etat: 'EN_COURS' }],
      });
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.VALIDE);
      expect(slotsAttendus3136().every((s) => s.resolu)).toBe(true);
      expect(etat.audit.some((a) => a.action === 'ROUVRIR')).toBe(false);
    });

    it.each([MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE, MatchLiveEtat.VALIDE])(
      'N°33 %s : 409 aussi (« EN_COURS ou au-delà »)',
      async (e) => {
        setLive(33, e, 1, 0);
        expect((await rouvrir(29)).status).toBe(409);
      },
    );

    it('N°33 ANNONCE : non bloquant', async () => {
      setLive(33, MatchLiveEtat.ANNONCE);
      expect((await rouvrir(29)).status).toBe(200);
    });

    it('N°33 PLANIFIE : les places de la Poule A (N°31 à 36) repassent en attente, TA_MATCHS remis aux libellés', async () => {
      setLive(33, MatchLiveEtat.PLANIFIE);

      const r = await rouvrir(29);

      expect(r.status).toBe(200);
      expect(r.body.matchLive).toMatchObject({ numMatch: 29, etat: 'TERMINE', validation: null });
      const slotsA = slotsAttendus3136().filter((s) => s.pouleCode === 'A');
      const slotsB = slotsAttendus3136().filter((s) => s.pouleCode === 'B');
      expect(slotsA.every((s) => !s.resolu && s.equipeIdResolu === null)).toBe(true);
      expect(slotsB.every((s) => s.resolu)).toBe(true); // ne dépendent pas du N°29
      expect(etat.ta.get(31)).toMatchObject({ equipeId1: null, equipe1Nom: '1er Poule A', equipeId2: 8 });
      expect(etat.ta.get(33)).toMatchObject({ equipeId1: null, equipe1Nom: '3e Poule A' });
      expect(etat.ta.get(29)).toMatchObject({ score1: null, score2: null, etat: '' });
      expect(r.body.placesRetirees).toHaveLength(6);
      expect(r.body.placesConservees).toEqual([]);
    });

    it('le résultat sort du classement et la validation est effacée', async () => {
      await rouvrir(29);

      const lorient = classement('A')!.equipes.find((e) => e.name === 'Lorient')!;
      expect(lorient.joues).toBe(4);
      expect(etat.live.get(29)).toMatchObject({ valideParInitiales: null, valideAt: null, vainqueurTabEquipeId: null });
    });

    it('audit ROUVRIR : motif, utilisateur, score validé ; exposé par GET :n/validation (récent d’abord)', async () => {
      await rouvrir(29, '  But attribué au mauvais joueur  ', 'uid-orga');

      expect(etat.audit.filter((a) => a.numMatch === 29).map((a) => a.action)).toEqual(['VALIDER', 'ROUVRIR']);
      expect(etat.audit.at(-1)).toMatchObject({ motif: 'But attribué au mauvais joueur', utilisateurId: 12, score1: 3, score2: 1 });
      const info = await appel('GET', '29/validation', { sub: 'uid-tdm' });
      expect(info.body.etat).toBe('TERMINE');
      expect(info.body.audit.map((a: any) => a.action)).toEqual(['ROUVRIR', 'VALIDER']);
    });

    it('une résolution manuelle est conservée et signalée', async () => {
      const manuel = slotsDe(35).find((s) => s.pouleCode === 'A')!;
      manuel.resoluManuellement = true;

      const r = await rouvrir(29);

      expect(etat.slots.get(manuel.id)).toMatchObject({ resolu: true, resoluManuellement: true });
      expect(r.body.placesRetirees).toHaveLength(5);
      expect(r.body.placesConservees).toEqual([expect.objectContaining({ slotId: manuel.id, raison: expect.stringMatching(/manuellement/) })]);
      expect(etat.ta.get(35)!.equipeId1).not.toBeNull();
    });

    it('SSE : match-live TERMINE puis resultat-match ROUVRIR, sans motif', async () => {
      await rouvrir(29, 'Motif confidentiel');

      expect(evenements.map((e) => e.type)).toEqual(['match-live', 'resultat-match']);
      expect(evenements[0]).toMatchObject({ etat: 'TERMINE' });
      expect(evenements[1]).toMatchObject({ action: 'ROUVRIR', pouleCode: 'A' });
      expect(evenements[1].matchsModifies.sort()).toEqual([31, 32, 33, 34, 35, 36]);
      expect(JSON.stringify(evenements)).not.toMatch(/confidentiel/);
    });

    it('revalider après réouverture : les places sont de nouveau attribuées', async () => {
      await rouvrir(29);
      const r = await valider(29, { initiales: 'KL' });

      expect(r.status).toBe(201);
      expect(slotsAttendus3136().every((s) => s.resolu)).toBe(true);
      expect(r.body.impact.placesAttribuees).toHaveLength(6);
    });

    it('motif trop court : 400 ; sans match_live : 404 ; rouvrir un match non validé : 409', async () => {
      expect((await rouvrir(29, ' ab  ')).status).toBe(400);
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.VALIDE);
      expect((await rouvrir(41)).status).toBe(404);
      setLive(41, MatchLiveEtat.TERMINE, 1, 0);
      expect((await rouvrir(41)).status).toBe(409);
    });

    it('échec dans la transaction : rollback complet (match_live, audit, slots, TA_MATCHS)', async () => {
      echecTransaction = 'panne MySQL';
      const avant = JSON.stringify([...etat.slots.values()]);

      const r = await rouvrir(29);

      expect(r.status).toBe(500);
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.VALIDE);
      expect(etat.audit.some((a) => a.action === 'ROUVRIR')).toBe(false);
      expect(JSON.stringify([...etat.slots.values()])).toBe(avant);
      expect(etat.ta.get(29)!.etat).toBe('x');
    });
  });

  // ---------- Autres refus de validation ----------

  describe('refus de validation', () => {
    it('match_live absent : 404', async () => {
      expect((await valider(29)).status).toBe(404);
      expect((await appel('GET', '29/validation', { sub: 'uid-tdm' })).status).toBe(404);
    });

    it.each([MatchLiveEtat.ANNONCE, MatchLiveEtat.EN_COURS, MatchLiveEtat.EN_PAUSE])(
      'match %s : 409 (doit être terminé)',
      async (e) => {
        setLive(29, e);
        const r = await valider(29);
        expect(r.status).toBe(409);
        expect(r.body.message).toMatch(/doit être terminé/);
      },
    );

    it.each([
      [{}, 'initiales absentes'],
      [{ initiales: 'J' }, '1 lettre'],
      [{ initiales: 'ABCDE' }, '5 lettres'],
      [{ initiales: 'J1' }, 'chiffre'],
      [{ initiales: 'JD', vainqueurTabEquipeId: -3 }, 'tirs au but négatif'],
      [{ initiales: 'JD', autre: 1 }, 'champ inconnu'],
    ])('DTO invalide (%j, %s) : 400', async (body) => {
      jouerPoule('A', [29]);
      expect((await valider(29, body)).status).toBe(400);
    });

    it('initiales accentuées admises et normalisées en majuscules', async () => {
      jouerPoule('A', [29]);
      const r = await valider(29, { initiales: 'éa' });
      expect(r.status).toBe(201);
      expect(r.body.matchLive.validation.initiales).toBe('ÉA');
    });

    it('contrôle bloquant dans le journal : 422 CONTROLES_BLOQUANTS, avec la cible', async () => {
      jouerPoule('A', [29]);
      etat.buts.set(900, new MatchBut(900, 29, 5, 501, 501, null, 300, new Date()));

      const r = await valider(29);

      expect(r.status).toBe(422);
      expect(r.body).toMatchObject({
        code: 'CONTROLES_BLOQUANTS',
        blocages: [{ code: 'PASSEUR_EGAL_BUTEUR', cible: { type: 'but', id: 900 } }],
      });
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.TERMINE);
      const info = await appel('GET', '29/validation', { sub: 'uid-tdm' });
      expect(info.body.blocages).toHaveLength(1);
    });

    it('échec dans la transaction de validation : rollback (match_live reste TERMINE, pas d’audit)', async () => {
      jouerPoule('A', [29]);
      echecTransaction = 'panne MySQL';

      expect((await valider(29)).status).toBe(500);
      expect(etat.live.get(29)!.etat).toBe(MatchLiveEtat.TERMINE);
      expect(etat.audit).toEqual([]);
      expect(evenements).toEqual([]);
    });
  });

  describe('GET :n/validation', () => {
    it('match TERMINE : équipes, aElimination, blocages ; aucune validation', async () => {
      jouerPoule('A', [29]);
      const r = await appel('GET', '29/validation', { sub: 'uid-tdm' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        numMatch: 29,
        etat: 'TERMINE',
        validation: null,
        aElimination: false,
        tabRequis: false,
        blocages: [],
        audit: [],
        equipes: { equipe1Nom: 'Lorient', equipe2Nom: 'Quimper' },
      });
    });

    it('match VALIDE : validation exposée, blocages non calculés', async () => {
      jouerPoule('A', [29]);
      await valider(29, { initiales: 'mn' });
      const r = await appel('GET', '29/validation', { sub: 'uid-tdm' });
      expect(r.body).toMatchObject({ etat: 'VALIDE', validation: { initiales: 'MN', vainqueurTabEquipeId: null }, blocages: [] });
      expect(r.body.audit).toHaveLength(1);
    });

    it('demi-finale : aElimination vrai (un slot attend son vainqueur)', async () => {
      setLive(41, MatchLiveEtat.TERMINE, 2, 2);
      const r = await appel('GET', '41/validation', { sub: 'uid-tdm' });
      expect(r.body).toMatchObject({ aElimination: true, tabRequis: true });
    });
  });
});
