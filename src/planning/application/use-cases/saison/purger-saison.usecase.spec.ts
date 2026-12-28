import { ConflictException, NotFoundException } from '@nestjs/common';
import { PurgerSaisonUseCase } from './purger-saison.usecase';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { BasculeConcurrenteError } from '../../../domain/repositories/saison-ta.repository';
import {
  COMPTEURS_2026,
  makeBascule,
  makeBasculeRepo,
  makeCaches,
  makeDumpStocke,
  makeSaisonRepo,
} from './__fixtures__/saison.fixtures';
import { makeSimulationResult } from '../../services/__fixtures__/planning.fixtures';

const AUTEUR = { utilisateurId: 1, auteurEmail: 'orga@example.test' };

function make() {
  const basculeRepo = makeBasculeRepo();
  const saisonRepo = makeSaisonRepo();
  const caches = makeCaches();
  const simulationCache = new PlanningSimulationCacheService();
  basculeRepo.trouver.mockResolvedValue(makeBascule({ statut: 'DUMP_OK' }));
  basculeRepo.lireDump.mockResolvedValue(makeDumpStocke());
  const notifications = { viderTout: jest.fn().mockResolvedValue(undefined) };
  const useCase = new PurgerSaisonUseCase(
    basculeRepo as any,
    saisonRepo as any,
    caches as any,
    simulationCache,
    notifications as any,
  );
  return {
    useCase,
    basculeRepo,
    saisonRepo,
    caches,
    simulationCache,
    notifications,
  };
}

async function refus(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ConflictException);
    return (e as ConflictException).getResponse() as {
      code: string;
      message: string;
      details: any;
    };
  }
  throw new Error('409 attendu');
}

describe('PurgerSaisonUseCase (étape 2, B7)', () => {
  it('dump valide et à jour : purge, vide les caches, renvoie la bascule', async () => {
    const { useCase, basculeRepo, saisonRepo, caches, simulationCache } =
      make();
    simulationCache.set(2, makeSimulationResult({ editionId: 2 }));
    basculeRepo.trouver
      .mockResolvedValueOnce(makeBascule({ statut: 'DUMP_OK' }))
      .mockResolvedValueOnce(
        makeBascule({ statut: 'PURGEE', volumesPurges: { TA_MATCHS: 2 } }),
      );

    const dto = await useCase.execute(2, 7, AUTEUR);

    expect(saisonRepo.purger).toHaveBeenCalledWith(7, AUTEUR);
    expect(caches.invaliderTout).toHaveBeenCalled();
    expect(simulationCache.get(2)).toBeNull();
    expect(dto).toMatchObject({
      statut: 'PURGEE',
      volumesPurges: { TA_MATCHS: 2 },
    });
  });

  it('supprime les abonnements push après la purge, jamais si elle échoue (ADR-010)', async () => {
    const reussie = make();
    reussie.basculeRepo.trouver
      .mockResolvedValueOnce(makeBascule({ statut: 'DUMP_OK' }))
      .mockResolvedValueOnce(makeBascule({ statut: 'PURGEE' }));
    await reussie.useCase.execute(2, 7, AUTEUR);
    expect(reussie.notifications.viderTout).toHaveBeenCalledTimes(1);

    const ratee = make();
    ratee.saisonRepo.purger.mockRejectedValue(new Error('panne'));
    await expect(ratee.useCase.execute(2, 7, AUTEUR)).rejects.toThrow('panne');
    expect(ratee.notifications.viderTout).not.toHaveBeenCalled();
  });

  it('404 si la bascule n’appartient pas à l’édition', async () => {
    const { useCase, basculeRepo } = make();
    basculeRepo.trouver.mockResolvedValue(makeBascule({ editionId: 9 }));
    await expect(useCase.execute(2, 7, AUTEUR)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('409 BASCULE_ETAPE_HORS_ORDRE si la bascule n’est plus à DUMP_OK', async () => {
    const { useCase, basculeRepo, saisonRepo } = make();
    basculeRepo.trouver.mockResolvedValue(makeBascule({ statut: 'PURGEE' }));
    expect((await refus(useCase.execute(2, 7, AUTEUR))).code).toBe(
      'BASCULE_ETAPE_HORS_ORDRE',
    );
    expect(saisonRepo.purger).not.toHaveBeenCalled();
  });

  describe('critère 2 : pas de purge sans dump réussi', () => {
    const cas: [
      string,
      (d: ReturnType<typeof makeDumpStocke>) => unknown,
      string,
    ][] = [
      ['absent', () => null, 'dump absent'],
      [
        'vide',
        (d) => ({ ...d, contenu: Buffer.alloc(0), taille: 0 }),
        'dump absent',
      ],
      [
        'de taille différente',
        (d) => ({ ...d, taille: d.taille + 1 }),
        'taille',
      ],
      [
        'à l’empreinte différente',
        (d) => ({ ...d, sha256: '0'.repeat(64) }),
        'sha256',
      ],
    ];
    it.each(cas)(
      'dump %s → BASCULE_DUMP_INVALIDE',
      async (_l, alterer, extrait) => {
        const { useCase, basculeRepo, saisonRepo } = make();
        basculeRepo.lireDump.mockResolvedValue(alterer(makeDumpStocke()));
        const r = await refus(useCase.execute(2, 7, AUTEUR));
        expect(r.code).toBe('BASCULE_DUMP_INVALIDE');
        expect(r.message).toContain(extrait);
        expect(saisonRepo.purger).not.toHaveBeenCalled();
      },
    );

    it('contenu non gzip → BASCULE_DUMP_INVALIDE (contenu illisible)', async () => {
      const { useCase, basculeRepo } = make();
      const contenu = Buffer.from('pas du gzip');
      const { createHash } =
        jest.requireActual<typeof import('crypto')>('crypto');
      basculeRepo.lireDump.mockResolvedValue({
        contenu,
        taille: contenu.length,
        sha256: createHash('sha256').update(contenu).digest('hex'),
        nomFichier: 'x.json',
      });
      const r = await refus(useCase.execute(2, 7, AUTEUR));
      expect(r.message).toContain('contenu illisible');
    });

    it('table TA_* manquante dans le dump → BASCULE_DUMP_INVALIDE', async () => {
      const { useCase, basculeRepo } = make();
      basculeRepo.lireDump.mockResolvedValue(
        makeDumpStocke((env) => {
          delete env.payload.ta_classement;
          return env;
        }),
      );
      const r = await refus(useCase.execute(2, 7, AUTEUR));
      expect(r.code).toBe('BASCULE_DUMP_INVALIDE');
      expect(r.message).toContain('ta_classement');
    });
  });

  it('tables modifiées depuis le dump → BASCULE_DUMP_PERIME avec la liste', async () => {
    const { useCase, saisonRepo } = make();
    saisonRepo.compteurs.mockResolvedValue({ ...COMPTEURS_2026, TA_MATCHS: 3 });
    const r = await refus(useCase.execute(2, 7, AUTEUR));
    expect(r.code).toBe('BASCULE_DUMP_PERIME');
    expect(r.details.tablesModifiees).toEqual(['TA_MATCHS']);
    expect(saisonRepo.purger).not.toHaveBeenCalled();
  });

  it('double clic (statut changé pendant la transaction) → 409 BASCULE_ETAPE_HORS_ORDRE, caches intacts', async () => {
    const { useCase, saisonRepo, caches } = make();
    saisonRepo.purger.mockRejectedValue(
      new BasculeConcurrenteError('déjà purgée'),
    );
    expect((await refus(useCase.execute(2, 7, AUTEUR))).code).toBe(
      'BASCULE_ETAPE_HORS_ORDRE',
    );
    expect(caches.invaliderTout).not.toHaveBeenCalled();
  });

  it('une autre erreur de purge est propagée telle quelle', async () => {
    const { useCase, saisonRepo } = make();
    saisonRepo.purger.mockRejectedValue(new Error('MySQL down'));
    await expect(useCase.execute(2, 7, AUTEUR)).rejects.toThrow('MySQL down');
  });
});
