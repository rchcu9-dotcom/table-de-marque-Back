import { ConflictException, NotFoundException } from '@nestjs/common';
import { gzipSync } from 'zlib';
import { AbandonnerBasculeUseCase } from './abandonner-bascule.usecase';
import { TelechargerDumpBasculeUseCase } from './telecharger-dump-bascule.usecase';
import { GetJournalBasculesUseCase } from './get-journal-bascules.usecase';
import { GetEtatSaisonUseCase } from './get-etat-saison.usecase';
import { SaisonTaGuardService } from '../../services/saison-ta-guard.service';
import {
  COMPTEURS_2026,
  makeBascule,
  makeBasculeRepo,
  makeSaisonRepo,
} from './__fixtures__/saison.fixtures';

const AUTEUR = { utilisateurId: 1, auteurEmail: 'orga@example.test' };

describe('AbandonnerBasculeUseCase', () => {
  it('DUMP_OK → ABANDONNEE avec l’auteur', async () => {
    const repo = makeBasculeRepo();
    repo.trouver.mockResolvedValue(makeBascule({ statut: 'DUMP_OK' }));
    repo.avancer.mockResolvedValue(
      makeBascule({ statut: 'ABANDONNEE', abandonneeAt: new Date() }),
    );
    const dto = await new AbandonnerBasculeUseCase(repo as any).execute(
      2,
      7,
      AUTEUR,
    );
    expect(repo.avancer).toHaveBeenCalledWith(
      7,
      ['DUMP_OK'],
      'ABANDONNEE',
      AUTEUR,
    );
    expect(dto.statut).toBe('ABANDONNEE');
  });

  it('impossible après la purge (409)', async () => {
    const repo = makeBasculeRepo();
    repo.trouver.mockResolvedValue(makeBascule({ statut: 'PURGEE' }));
    await expect(
      new AbandonnerBasculeUseCase(repo as any).execute(2, 7, AUTEUR),
    ).rejects.toThrow(ConflictException);
    expect(repo.avancer).not.toHaveBeenCalled();
  });

  it('changement concurrent (avancer renvoie null) → 409', async () => {
    const repo = makeBasculeRepo();
    repo.trouver.mockResolvedValue(makeBascule({ statut: 'DUMP_OK' }));
    repo.avancer.mockResolvedValue(null);
    await expect(
      new AbandonnerBasculeUseCase(repo as any).execute(2, 7, AUTEUR),
    ).rejects.toThrow(ConflictException);
  });
});

describe('TelechargerDumpBasculeUseCase (B6)', () => {
  const json = Buffer.from('{"formatVersion":1}');
  function make() {
    const repo = makeBasculeRepo();
    repo.trouver.mockResolvedValue(makeBascule());
    repo.lireDump.mockResolvedValue({
      contenu: gzipSync(json),
      sha256: 'x',
      taille: 1,
      nomFichier: 'dump.json',
    });
    return { repo, useCase: new TelechargerDumpBasculeUseCase(repo as any) };
  }

  it('renvoie le fichier stocké décompressé par défaut', async () => {
    const { useCase } = make();
    const f = await useCase.execute(2, 7);
    expect(f.contenu.equals(json)).toBe(true);
    expect(f).toMatchObject({
      nomFichier: 'dump.json',
      contentType: 'application/json; charset=utf-8',
    });
  });

  it('renvoie le gzip brut sur demande', async () => {
    const { useCase } = make();
    const f = await useCase.execute(2, 7, true);
    expect(f).toMatchObject({
      nomFichier: 'dump.json.gz',
      contentType: 'application/gzip',
    });
  });

  it('404 sans dump, ou pour une bascule d’une autre édition', async () => {
    const { useCase, repo } = make();
    repo.lireDump.mockResolvedValue(null);
    await expect(useCase.execute(2, 7)).rejects.toThrow(NotFoundException);
    repo.trouver.mockResolvedValue(makeBascule({ editionId: 3 }));
    await expect(useCase.execute(2, 7)).rejects.toThrow(NotFoundException);
  });
});

describe('GetJournalBasculesUseCase (B12)', () => {
  it('mappe les bascules de l’édition en DTO, sans blob', async () => {
    const repo = makeBasculeRepo();
    repo.journal.mockResolvedValue([
      makeBascule({ id: 2 }),
      makeBascule({ id: 1, statut: 'ABANDONNEE' }),
    ]);
    const journal = await new GetJournalBasculesUseCase(repo as any).execute(2);
    expect(repo.journal).toHaveBeenCalledWith(2);
    expect(journal.map((b) => [b.id, b.statut])).toEqual([
      [2, 'DUMP_OK'],
      [1, 'ABANDONNEE'],
    ]);
    expect(journal[0].dumpAt).toBe('2026-11-22T10:00:00.000Z');
    expect(journal[0].dump).toEqual({
      nomFichier: 'dump.json',
      tailleOctets: 120,
      sha256: 'a'.repeat(64),
    });
  });
});

describe('GetEtatSaisonUseCase', () => {
  function make(etape = 'CLOTUREE') {
    const prisma = {
      inscEdition: {
        findUnique: jest.fn().mockResolvedValue({ id: 2, etape }),
      },
    };
    const editions = {
      getEditionActive: jest.fn().mockResolvedValue({ id: 2 }),
    };
    const basculeRepo = makeBasculeRepo();
    const saisonRepo = makeSaisonRepo();
    const jours = {
      findByEdition: jest
        .fn()
        .mockResolvedValue([{ date: new Date('2027-05-14T00:00:00Z') }]),
    };
    const guard = new SaisonTaGuardService(
      jours as any,
      saisonRepo as any,
      basculeRepo as any,
    );
    const useCase = new GetEtatSaisonUseCase(
      prisma as any,
      editions as any,
      guard,
      basculeRepo as any,
      saisonRepo as any,
    );
    return { useCase, prisma, editions, basculeRepo, saisonRepo };
  }

  it('critère 1 en lecture : refus exposé sans lever d’erreur, bascule possible', async () => {
    const { useCase, saisonRepo } = make();
    saisonRepo.statsMatchs.mockResolvedValue({
      total: 78,
      horsPlage: 78,
      premiere: 'a',
      derniere: 'b',
    });
    const etat = await useCase.execute(2);
    expect(etat).toMatchObject({
      confirmationAutorisee: false,
      refus: { code: 'SAISON_TA_MATCHS_HORS_SAISON' },
      etapeEdition: 'CLOTUREE',
      editionActiveId: 2,
      basculeEnCours: null,
      basculePossible: true,
      basculeImpossibleRaison: null,
      compteurs: COMPTEURS_2026,
    });
  });

  it('bascule impossible : raison exposée ; bascule en cours en DTO', async () => {
    const { useCase, basculeRepo } = make('INSCRIPTIONS_OUVERTES');
    let etat = await useCase.execute(2);
    expect(etat.basculePossible).toBe(false);
    expect(etat.basculeImpossibleRaison).toContain('CLOTUREE');

    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ editionId: 2, statut: 'PURGEE' }),
    );
    etat = await useCase.execute(2);
    expect(etat.basculeEnCours).toMatchObject({ id: 7, statut: 'PURGEE' });
    expect(etat.editionProprietaireId).toBe(2);
  });

  it('aucune édition active : editionActiveId null', async () => {
    const { useCase, editions } = make();
    editions.getEditionActive.mockRejectedValue(new NotFoundException());
    expect((await useCase.execute(2)).editionActiveId).toBeNull();
  });

  it('404 si l’édition est introuvable', async () => {
    const { useCase, prisma } = make();
    prisma.inscEdition.findUnique.mockResolvedValue(null);
    await expect(useCase.execute(2)).rejects.toThrow(NotFoundException);
  });
});
