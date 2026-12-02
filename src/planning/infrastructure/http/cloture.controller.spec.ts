import { ForbiddenException } from '@nestjs/common';
import { ClotureController } from './cloture.controller';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';

describe('ClotureController (spec cloture-2, C1 / C15)', () => {
  function monter() {
    const etatCloture = { evaluer: jest.fn().mockResolvedValue({ editionId: 4 }) };
    const publier = { execute: jest.fn().mockResolvedValue({ editionId: 4, affichagePlanningPublic: true }) };
    const depublier = { execute: jest.fn().mockResolvedValue({ editionId: 4, affichagePlanningPublic: false }) };
    const lancer = { execute: jest.fn().mockResolvedValue({ id: 4, etape: 'TOURNOI_DEMARRE' }) };
    const controller = new ClotureController(
      etatCloture as any,
      publier as any,
      depublier as any,
      lancer as any,
    );
    return { controller, etatCloture, publier, depublier, lancer };
  }

  const user = { id: 12, email: 'orga@rchc.fr' } as any;

  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it('toutes les routes exigent le rôle ORGANISATEUR (aucune route publique)', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ClotureController)).toEqual(['ORGANISATEUR']);
  });

  it('GET cloture : délègue à EtatClotureService', async () => {
    const { controller, etatCloture } = monter();
    await expect(controller.etat(4)).resolves.toEqual({ editionId: 4 });
    expect(etatCloture.evaluer).toHaveBeenCalledWith(4);
  });

  it('GET cloture reste lisible en mode lecture seule', async () => {
    process.env.API_READ_ONLY = 'true';
    const { controller } = monter();
    await expect(controller.etat(4)).resolves.toEqual({ editionId: 4 });
  });

  it("POST publier-planning : transmet l'auteur", async () => {
    const { controller, publier } = monter();
    await controller.publierPlanning(4, user);
    expect(publier.execute).toHaveBeenCalledWith(4, { utilisateurId: 12, auteurEmail: 'orga@rchc.fr' });
  });

  it('POST depublier-planning : délègue', async () => {
    const { controller, depublier } = monter();
    await controller.depublierPlanning(4);
    expect(depublier.execute).toHaveBeenCalledWith(4);
  });

  it("POST demarrer-tournoi : passe par LancerTournoiUseCase avec l'auteur", async () => {
    const { controller, lancer } = monter();
    await expect(controller.demarrer(4, user)).resolves.toMatchObject({ etape: 'TOURNOI_DEMARRE' });
    expect(lancer.execute).toHaveBeenCalledWith(4, { utilisateurId: 12, auteurEmail: 'orga@rchc.fr' });
  });

  it('auteur absent : identifiants nuls', async () => {
    const { controller, publier } = monter();
    await controller.publierPlanning(4, undefined as any);
    expect(publier.execute).toHaveBeenCalledWith(4, { utilisateurId: null, auteurEmail: null });
  });

  it.each([
    ['publierPlanning', (c: ClotureController) => c.publierPlanning(4, user)],
    ['depublierPlanning', (c: ClotureController) => c.depublierPlanning(4)],
    ['demarrer', (c: ClotureController) => c.demarrer(4, user)],
  ] as const)('%s : refusé (403) en mode lecture seule, sans appeler le use case', (_nom, appel) => {
    process.env.API_READ_ONLY = 'true';
    const { controller, publier, depublier, lancer } = monter();
    expect(() => appel(controller)).toThrow(ForbiddenException);
    expect(publier.execute).not.toHaveBeenCalled();
    expect(depublier.execute).not.toHaveBeenCalled();
    expect(lancer.execute).not.toHaveBeenCalled();
  });
});
