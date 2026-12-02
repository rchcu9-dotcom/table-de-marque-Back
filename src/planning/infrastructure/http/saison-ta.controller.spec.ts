import { ForbiddenException, StreamableFile } from '@nestjs/common';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { SaisonTaController } from './saison-ta.controller';

const USER = { id: 3, email: 'orga@example.test', role: 'ORGANISATEUR' } as any;
const AUTEUR = { utilisateurId: 3, auteurEmail: 'orga@example.test' };

function make() {
  const uc = {
    getEtat: { execute: jest.fn().mockResolvedValue({ editionId: 2 }) },
    demarrer: { execute: jest.fn().mockResolvedValue({ id: 7 }) },
    telechargerDump: {
      execute: jest.fn().mockResolvedValue({
        contenu: Buffer.from('{}'),
        nomFichier: 'dump.json',
        contentType: 'application/json; charset=utf-8',
      }),
    },
    purger: { execute: jest.fn().mockResolvedValue({ id: 7 }) },
    synchroniser: {
      executerEtape: jest.fn().mockResolvedValue({ id: 7 }),
      executerRejouable: jest.fn().mockResolvedValue({ basculeId: null }),
    },
    abandonner: { execute: jest.fn().mockResolvedValue({ id: 7 }) },
    getJournal: { execute: jest.fn().mockResolvedValue([]) },
  };
  const controller = new SaisonTaController(
    uc.getEtat as any,
    uc.demarrer as any,
    uc.telechargerDump as any,
    uc.purger as any,
    uc.synchroniser as any,
    uc.abandonner as any,
    uc.getJournal as any,
  );
  return { controller, uc };
}

describe('SaisonTaController (B16)', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it('réservé à l’organisateur, aucune route publique', () => {
    expect(Reflect.getMetadata(ROLES_KEY, SaisonTaController)).toEqual([
      'ORGANISATEUR',
    ]);
    const proto = SaisonTaController.prototype as unknown as Record<
      string,
      unknown
    >;
    for (const nom of Object.getOwnPropertyNames(proto).filter(
      (n) => n !== 'constructor',
    )) {
      expect(
        Reflect.getMetadata(IS_PUBLIC_KEY, proto[nom] as object),
      ).toBeUndefined();
    }
  });

  it('délègue les lectures', async () => {
    const { controller, uc } = make();
    await controller.etat(2);
    await controller.journal(2);
    expect(uc.getEtat.execute).toHaveBeenCalledWith(2);
    expect(uc.getJournal.execute).toHaveBeenCalledWith(2);
  });

  it('transmet l’auteur (@CurrentUser) aux écritures', async () => {
    const { controller, uc } = make();
    await controller.demarrerBascule(2, USER);
    await controller.purge(2, 7, { confirmation: 'PURGER' }, USER);
    await controller.synchroniserEtape(2, 7, USER);
    await controller.abandonnerBascule(2, 7, USER);
    await controller.synchroniserRejouable(2, USER);
    expect(uc.demarrer.execute).toHaveBeenCalledWith(2, AUTEUR);
    expect(uc.purger.execute).toHaveBeenCalledWith(2, 7, AUTEUR);
    expect(uc.synchroniser.executerEtape).toHaveBeenCalledWith(2, 7, AUTEUR);
    expect(uc.abandonner.execute).toHaveBeenCalledWith(2, 7, AUTEUR);
    expect(uc.synchroniser.executerRejouable).toHaveBeenCalledWith(2, AUTEUR);
  });

  it('auteur inconnu : identifiants à null', async () => {
    const { controller, uc } = make();
    await controller.demarrerBascule(2, undefined as any);
    expect(uc.demarrer.execute).toHaveBeenCalledWith(2, {
      utilisateurId: null,
      auteurEmail: null,
    });
  });

  it('API en lecture seule : les écritures sont refusées (403)', () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, uc } = make();
    expect(() => controller.demarrerBascule(2, USER)).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.purge(2, 7, { confirmation: 'PURGER' }, USER),
    ).toThrow(ForbiddenException);
    expect(() => controller.synchroniserRejouable(2, USER)).toThrow(
      ForbiddenException,
    );
    expect(uc.purger.execute).not.toHaveBeenCalled();
  });

  it('téléchargement : pièce jointe, no-store, en-tête exposé pour le front, gzip sur demande', async () => {
    const { controller, uc } = make();
    const res = { set: jest.fn() };
    const fichier = await controller.dump(2, 7, undefined, res as any);
    expect(fichier).toBeInstanceOf(StreamableFile);
    expect(uc.telechargerDump.execute).toHaveBeenCalledWith(2, 7, false);
    expect(res.set).toHaveBeenCalledWith({
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="dump.json"',
      'Cache-Control': 'private, no-store',
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    await controller.dump(2, 7, 'gzip', res as any);
    expect(uc.telechargerDump.execute).toHaveBeenLastCalledWith(2, 7, true);
  });
});
