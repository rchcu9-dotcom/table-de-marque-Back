/**
 * CA5 — Non-régression sur les données 2026 (fixture extraite du dump prod).
 *
 * Compare les classements calculés par le code actuel avec ceux de l'ancien
 * `MySqlTentativeAtelierRepository.findAll()` (avant le correctif « non saisi ≠ 0 »),
 * recopié ici à l'identique sous `legacyFindAll`.
 *
 * Écart attendu et seul écart admis : les 2 joueurs de champ 2026 dont les 3 tirs sont NULL
 * (ID 112 et 195) ne sont plus classés à l'atelier tir avec 0 point.
 */
import { GetClassementAtelierUseCase } from '@/application/challenge/use-cases/get-classement-atelier.usecase';
import { GetClassementGlobalUseCase } from '@/application/challenge/use-cases/get-classement-global.usecase';
import { TentativeAtelier } from '@/domain/challenge/entities/tentative-atelier.entity';
import { TentativeAtelierRepository } from '@/domain/challenge/repositories/tentative-atelier.repository';
import {
  ClassementEntry,
  ClassementService,
} from '@/domain/challenge/services/classement.service';
import { MySqlAtelierRepository } from '@/infrastructure/persistence/mysql/mysql-atelier.repository';
import { MySqlTentativeAtelierRepository } from '@/infrastructure/persistence/mysql/mysql-tentative-atelier.repository';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import {
  CHALLENGE_2026_EQUIPES,
  CHALLENGE_2026_JOUEURS,
  Challenge2026JoueurRow,
} from '../../fixtures/challenge-2026.fixture';

const JOUEURS_SANS_TIR_2026 = ['112', '195'];
const DATE = new Date('2026-05-23T09:00:00Z');

function parseTempsMs(s: string | null | undefined): number {
  if (!s || s === '0:00:00:000') return 0;
  const parts = s.split(':');
  if (parts.length !== 4) return 0;
  const [h, m, sec, ms] = parts.map(Number);
  return h * 3_600_000 + m * 60_000 + sec * 1_000 + ms;
}

/** Copie de la logique d'avant le correctif : 3 tentatives systématiques pour un joueur de champ. */
function legacyFindAll(rows: Challenge2026JoueurRow[]): TentativeAtelier[] {
  const attempts: TentativeAtelier[] = [];
  rows.forEach((row) => {
    if (row.POSITION === 'G') {
      const gardienVitesse = row.GARDIEN_TIME_VITESSE ?? 0;
      const gardienAtelier = row.GARDIEN_TIME_ATELIER ?? 0;
      if (gardienVitesse > 0) {
        attempts.push(
          new TentativeAtelier(`${row.ID}-gardien-vitesse`, 'atelier-gardien-vitesse', String(row.ID), 'vitesse',
            { type: 'vitesse', tempsMs: gardienVitesse }, DATE),
        );
      }
      if (gardienAtelier > 0) {
        attempts.push(
          new TentativeAtelier(`${row.ID}-gardien-arret`, 'atelier-gardien-arret', String(row.ID), 'gardien_arret',
            {
              type: 'gardien_arret',
              tempsMs: gardienAtelier,
              nbButs: row.GARDIEN_NB_BUT ?? 0,
              tempsTotal: row.GARDIEN_TIME_TOTAL ?? 0,
            }, DATE),
        );
      }
    } else {
      const tirs = [row.TIR1, row.TIR2, row.TIR3].map((v) => (typeof v === 'number' ? v : 0));
      const tempsTotal = parseTempsMs(row.TEMPS_TOTAL);
      attempts.push(
        new TentativeAtelier(`${row.ID}-vitesse`, 'atelier-vitesse', String(row.ID), 'vitesse',
          { type: 'vitesse', tempsMs: Math.max(0, row.TIME_VITESSE ?? 0), ...(tempsTotal > 0 ? { tempsTotal } : {}) }, DATE),
        new TentativeAtelier(`${row.ID}-tir`, 'atelier-tir', String(row.ID), 'tir',
          { type: 'tir', tirs, totalPoints: tirs.reduce((a, b) => a + b, 0) }, DATE),
        new TentativeAtelier(`${row.ID}-glisse`, 'atelier-glisse', String(row.ID), 'glisse_crosse',
          { type: 'glisse_crosse', tempsMs: Math.max(0, row.TIME_SLALOM ?? 0), penalites: Math.max(0, row.NB_PORTES ?? 0) }, DATE),
      );
    }
  });
  return attempts;
}

class FixedTentativeRepository extends TentativeAtelierRepository {
  constructor(private readonly items: TentativeAtelier[]) {
    super();
  }
  create(t: TentativeAtelier): Promise<TentativeAtelier> {
    return Promise.resolve(t);
  }
  findAll(): Promise<TentativeAtelier[]> {
    return Promise.resolve(this.items);
  }
  findByAtelier(atelierId: string): Promise<TentativeAtelier[]> {
    return Promise.resolve(this.items.filter((t) => t.atelierId === atelierId));
  }
  clear(): Promise<void> {
    return Promise.resolve();
  }
}

const ATELIERS_J1 = [
  'atelier-vitesse',
  'atelier-tir',
  'atelier-glisse',
  'atelier-gardien-vitesse',
  'atelier-gardien-arret',
];

const resume = (c: ClassementEntry[]) => c.map((e) => [e.joueurId, e.score, e.extra]);

describe('CA5 — non-régression challenge 2026', () => {
  let actuel: TentativeAtelier[];
  let ancien: TentativeAtelier[];
  const ateliers = new MySqlAtelierRepository();
  const service = new ClassementService();

  beforeAll(async () => {
    const prisma = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce(CHALLENGE_2026_JOUEURS)
        .mockResolvedValueOnce(CHALLENGE_2026_EQUIPES),
    } as unknown as PrismaService;
    actuel = await new MySqlTentativeAtelierRepository(prisma).findAll();
    ancien = legacyFindAll(CHALLENGE_2026_JOUEURS);
  });

  it('la fixture correspond au profil 2026 attendu', () => {
    expect(CHALLENGE_2026_JOUEURS).toHaveLength(198);
    expect(CHALLENGE_2026_JOUEURS.filter((r) => r.POSITION === 'G')).toHaveLength(23);
    const sansTir = CHALLENGE_2026_JOUEURS.filter(
      (r) => r.POSITION !== 'G' && r.TIR1 === null && r.TIR2 === null && r.TIR3 === null,
    ).map((r) => String(r.ID));
    expect(sansTir).toEqual(JOUEURS_SANS_TIR_2026);
  });

  it('seules les tentatives tir des 2 joueurs sans tir disparaissent', () => {
    const idsActuels = new Set(actuel.map((t) => t.id));
    const retirees = ancien.filter((t) => !idsActuels.has(t.id)).map((t) => t.id);
    expect(retirees).toEqual(JOUEURS_SANS_TIR_2026.map((id) => `${id}-tir`));
    expect(actuel).toHaveLength(ancien.length - 2);
    // Les tentatives conservées sont strictement identiques (id, atelier, joueur, metrics).
    const parId = new Map(ancien.map((t) => [t.id, t]));
    actuel.forEach((t) => {
      const legacy = parId.get(t.id)!;
      expect([t.atelierId, t.joueurId, t.type, t.metrics]).toEqual([
        legacy.atelierId,
        legacy.joueurId,
        legacy.type,
        legacy.metrics,
      ]);
    });
  });

  it.each(['atelier-vitesse', 'atelier-glisse', 'atelier-gardien-vitesse', 'atelier-gardien-arret'])(
    'classement %s strictement identique (ordre, score, extra)',
    async (atelierId) => {
      const atelier = (await ateliers.findById(atelierId))!;
      const nouveau = service.compute(atelier, actuel.filter((t) => t.atelierId === atelierId));
      const legacy = service.compute(atelier, ancien.filter((t) => t.atelierId === atelierId));
      expect(nouveau).toEqual(legacy);
    },
  );

  it('classement tir : même ordre relatif, les 2 joueurs sans tir en moins', async () => {
    const atelier = (await ateliers.findById('atelier-tir'))!;
    const nouveau = service.compute(atelier, actuel.filter((t) => t.atelierId === 'atelier-tir'));
    const legacy = service.compute(atelier, ancien.filter((t) => t.atelierId === 'atelier-tir'));
    expect(resume(nouveau)).toEqual(
      resume(legacy.filter((e) => !JOUEURS_SANS_TIR_2026.includes(e.joueurId))),
    );
    expect(nouveau.map((e) => e.ordre)).toEqual(nouveau.map((_, i) => i + 1));
    // Les vrais 0 (3 tirs saisis à 0) restent classés.
    expect(nouveau.filter((e) => e.score === 0)).toHaveLength(8);
  });

  it('repères figés via le use case (tailles et podiums 2026)', async () => {
    const useCase = new GetClassementAtelierUseCase(
      ateliers,
      new FixedTentativeRepository(actuel),
      service,
    );
    const podium = async (id: string) => {
      const c = await useCase.execute(id);
      return { n: c.length, top: c.slice(0, 3).map((e) => [e.joueurId, e.score]) };
    };
    await expect(podium('atelier-vitesse')).resolves.toEqual({
      n: 175,
      top: [['188', 14013], ['103', 14664], ['196', 14767]],
    });
    await expect(podium('atelier-tir')).resolves.toEqual({
      n: 173,
      top: [['194', 6], ['9', 5], ['23', 5]],
    });
    await expect(podium('atelier-glisse')).resolves.toEqual({
      n: 175,
      top: [['35', 19150], ['196', 19812], ['160', 19843]],
    });
    await expect(podium('atelier-gardien-vitesse')).resolves.toEqual({
      n: 23,
      top: [['73', 17455], ['154', 18787], ['170', 19426]],
    });
    await expect(podium('atelier-gardien-arret')).resolves.toEqual({
      n: 23,
      top: [['73', 15295], ['187', 16004], ['154', 16030]],
    });
  });

  it('classement global : mêmes joueurs, seul l’atelier tir des 2 joueurs sans tir disparaît', async () => {
    const run = (items: TentativeAtelier[]) =>
      new GetClassementGlobalUseCase(ateliers, new FixedTentativeRepository(items), service).execute();
    const [nouveau, legacy] = await Promise.all([run(actuel), run(ancien)]);

    expect(new Set(nouveau.map((e) => e.joueurId))).toEqual(new Set(legacy.map((e) => e.joueurId)));
    const ateliersDe = (list: typeof nouveau) =>
      new Map(list.map((e) => [e.joueurId, e.details.map((d) => d.atelierId).sort()]));
    const n = ateliersDe(nouveau);
    const l = ateliersDe(legacy);
    l.forEach((ateliersLegacy, joueurId) => {
      const attendus = JOUEURS_SANS_TIR_2026.includes(joueurId)
        ? ateliersLegacy.filter((a) => a !== 'atelier-tir')
        : ateliersLegacy;
      expect(n.get(joueurId)).toEqual(attendus);
    });
    // Seuls les ateliers J1 alimentent le global (pas de finales J3 dans ta_joueurs J1).
    nouveau.forEach((e) => e.details.forEach((d) => expect(ATELIERS_J1).toContain(d.atelierId)));
  });
});
