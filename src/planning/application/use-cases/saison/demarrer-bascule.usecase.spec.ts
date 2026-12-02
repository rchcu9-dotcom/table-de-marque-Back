import { ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { gunzipSync } from 'zlib';
import { DemarrerBasculeUseCase } from './demarrer-bascule.usecase';
import { SaisonTaGuardService } from '../../services/saison-ta-guard.service';
import { verifierEnveloppe } from '../../../domain/saison/dump-ta';
import {
  makeBascule,
  makeBasculeRepo,
  makeSaisonRepo,
  payload2026,
} from './__fixtures__/saison.fixtures';

const AUTEUR = { utilisateurId: 1, auteurEmail: 'orga@example.test' };

function make(etape = 'CLOTUREE', editionActiveId = 2) {
  const prisma = {
    inscEdition: { findUnique: jest.fn().mockResolvedValue({ id: 2, etape }) },
  };
  const editions = {
    getEditionActive: jest.fn().mockResolvedValue({ id: editionActiveId }),
  };
  const exportTa = {
    execute: jest
      .fn()
      .mockResolvedValue({
        filename: 'dump-ta-2026-rchc.json',
        payload: payload2026(),
      }),
  };
  const basculeRepo = makeBasculeRepo();
  const saisonRepo = makeSaisonRepo();
  const guard = new SaisonTaGuardService(
    { findByEdition: jest.fn().mockResolvedValue([]) } as any,
    saisonRepo as any,
    basculeRepo as any,
  );
  basculeRepo.creerAvecDump.mockImplementation(async (input) =>
    makeBascule({
      editionId: input.editionId,
      editionSortanteId: input.editionSortanteId,
      dump: {
        id: 30,
        nomFichier: input.dump.nomFichier,
        tailleOctets: input.dump.taille,
        sha256: input.dump.sha256,
      },
    }),
  );
  basculeRepo.remplacerDump.mockImplementation(async () =>
    makeBascule({ id: 7 }),
  );
  const useCase = new DemarrerBasculeUseCase(
    prisma as any,
    editions as any,
    exportTa as any,
    guard,
    basculeRepo as any,
    saisonRepo as any,
  );
  return { useCase, prisma, editions, exportTa, basculeRepo, saisonRepo };
}

async function codeRefus(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ConflictException);
    return ((e as ConflictException).getResponse() as { code: string }).code;
  }
  throw new Error('409 attendu');
}

describe('DemarrerBasculeUseCase (étape 1, B5–B6)', () => {
  it('404 si l’édition est introuvable', async () => {
    const { useCase, prisma } = make();
    prisma.inscEdition.findUnique.mockResolvedValue(null);
    await expect(useCase.execute(2, AUTEUR)).rejects.toThrow(NotFoundException);
  });

  it('crée la bascule avec un dump gzip relisible contenant les 5 tables (critère 2)', async () => {
    const { useCase, basculeRepo, exportTa } = make();
    const dto = await useCase.execute(2, AUTEUR);

    expect(exportTa.execute).toHaveBeenCalledWith(2);
    const input = basculeRepo.creerAvecDump.mock.calls[0][0];
    expect(input).toMatchObject({
      editionId: 2,
      editionSortanteId: null,
      ...AUTEUR,
    });
    expect(input.dump.taille).toBe(input.dump.contenu.length);
    expect(input.dump.sha256).toBe(
      createHash('sha256').update(input.dump.contenu).digest('hex'),
    );
    expect(input.dump.nomFichier).toMatch(
      /^dump-ta-2026-rchc-bascule-.+\.json$/,
    );

    const env: unknown = JSON.parse(
      gunzipSync(input.dump.contenu).toString('utf8'),
    );
    verifierEnveloppe(env);
    expect(env.compteurs).toEqual(input.dump.compteurs);
    expect(env.payload.TA_MATCHS).toHaveLength(2);
    expect(env.complements.planning_match_slots).toHaveLength(1);

    expect(dto).toMatchObject({
      id: 7,
      statut: 'DUMP_OK',
      dump: { sha256: input.dump.sha256 },
    });
    expect(dto).not.toHaveProperty('dump.contenu');
  });

  it('nomme le dump d’après l’édition sortante quand une bascule a déjà eu lieu', async () => {
    const { useCase, basculeRepo, exportTa } = make();
    basculeRepo.derniereTerminee.mockResolvedValue(
      makeBascule({ editionId: 1, statut: 'TERMINEE' }),
    );
    await useCase.execute(2, AUTEUR);
    expect(exportTa.execute).toHaveBeenCalledWith(1);
    expect(basculeRepo.creerAvecDump.mock.calls[0][0].editionSortanteId).toBe(
      1,
    );
  });

  it('reprise à DUMP_OK pour la même édition : refait le dump (remplacerDump)', async () => {
    const { useCase, basculeRepo } = make();
    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ id: 7, editionId: 2, statut: 'DUMP_OK' }),
    );
    await useCase.execute(2, AUTEUR);
    expect(basculeRepo.remplacerDump).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ sha256: expect.any(String) }),
      AUTEUR,
    );
    expect(basculeRepo.creerAvecDump).not.toHaveBeenCalled();
  });

  it('reprise après la purge : renvoie l’état sans nouveau dump', async () => {
    const { useCase, basculeRepo, exportTa } = make('TOURNOI_DEMARRE');
    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ id: 7, editionId: 2, statut: 'PURGEE' }),
    );
    const dto = await useCase.execute(2, AUTEUR);
    expect(dto.statut).toBe('PURGEE');
    expect(exportTa.execute).not.toHaveBeenCalled();
  });

  it('409 BASCULE_EN_COURS_AUTRE_EDITION', async () => {
    const { useCase, basculeRepo } = make();
    basculeRepo.enCours.mockResolvedValue(makeBascule({ editionId: 9 }));
    expect(await codeRefus(useCase.execute(2, AUTEUR))).toBe(
      'BASCULE_EN_COURS_AUTRE_EDITION',
    );
  });

  it('409 BASCULE_ETAPE_INVALIDE hors CLOTUREE, ou si l’édition n’est pas active', async () => {
    expect(
      await codeRefus(make('INSCRIPTIONS_OUVERTES').useCase.execute(2, AUTEUR)),
    ).toBe('BASCULE_ETAPE_INVALIDE');
    expect(
      await codeRefus(make('CLOTUREE', 3).useCase.execute(2, AUTEUR)),
    ).toBe('BASCULE_ETAPE_INVALIDE');
  });

  it('409 BASCULE_ETAPE_INVALIDE si aucune édition active n’est résolue', async () => {
    const { useCase, editions } = make();
    editions.getEditionActive.mockRejectedValue(new NotFoundException());
    expect(await codeRefus(useCase.execute(2, AUTEUR))).toBe(
      'BASCULE_ETAPE_INVALIDE',
    );
  });

  it('409 BASCULE_DUMP_TROP_GROS au-delà de 16 Mo', async () => {
    const { useCase, exportTa, basculeRepo } = make();
    const { randomBytes } =
      jest.requireActual<typeof import('crypto')>('crypto');
    // Base64 aléatoire : 17 Mo d’octets → ~22,7 Mo de texte → ~17 Mo une fois gzippé (> 16 Mo).
    exportTa.execute.mockResolvedValue({
      filename: 'dump.json',
      payload: {
        ...payload2026(),
        ta_joueurs: [
          { blob: randomBytes(17 * 1024 * 1024).toString('base64') },
        ],
      },
    });
    expect(await codeRefus(useCase.execute(2, AUTEUR))).toBe(
      'BASCULE_DUMP_TROP_GROS',
    );
    expect(basculeRepo.creerAvecDump).not.toHaveBeenCalled();
  });
});
