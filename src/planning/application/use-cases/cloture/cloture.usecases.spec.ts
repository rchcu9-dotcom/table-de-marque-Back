import { ConflictException, NotFoundException } from '@nestjs/common';
import { PublierPlanningUseCase } from './publier-planning.usecase';
import { DepublierPlanningUseCase } from './depublier-planning.usecase';
import { LancerTournoiUseCase } from './lancer-tournoi.usecase';

const E = 3;
const AUTEUR = { utilisateurId: 9, auteurEmail: 'orga@rchc.fr' };

const etatCloture = (overrides: Record<string, unknown> = {}) => ({
  editionId: E,
  etape: 'CLOTUREE',
  affichagePlanningPublic: false,
  lignes: [],
  publiable: true,
  manquantes: [],
  ...overrides,
});

/** Trace l'ordre des effets : synchronisation, écritures, caches. */
function monter(options: {
  edition?: { etape: string; affichagePlanningPublic: boolean } | null;
  relue?: { etape: string; affichagePlanningPublic: boolean };
  etat?: Record<string, unknown>;
  count?: number;
  synchroEchoue?: boolean;
}) {
  const ordre: string[] = [];
  const findUnique = jest.fn();
  findUnique.mockResolvedValueOnce(
    options.edition === undefined ? { etape: 'CLOTUREE', affichagePlanningPublic: false } : options.edition,
  );
  if (options.relue) findUnique.mockResolvedValueOnce(options.relue);
  const updateMany = jest.fn().mockImplementation(async () => {
    ordre.push('updateMany');
    return { count: options.count ?? 1 };
  });
  const prisma = { inscEdition: { findUnique, updateMany } };
  const evaluer = jest.fn().mockImplementation(async () => {
    ordre.push('evaluer');
    return etatCloture(options.etat);
  });
  const rosters = {
    synchroniser: jest.fn().mockImplementation(async () => {
      ordre.push('synchroniser');
      if (options.synchroEchoue) throw new ConflictException('SAISON_TA_AUTRE_EDITION');
      return {};
    }),
  };
  const caches = {
    invaliderTout: jest.fn().mockImplementation(async () => {
      ordre.push('caches');
    }),
  };
  const demarrer = {
    execute: jest.fn().mockImplementation(async () => {
      ordre.push('demarrer');
      return { id: E, etape: 'TOURNOI_DEMARRE' };
    }),
  };
  return {
    ordre,
    prisma,
    evaluer,
    rosters,
    caches,
    demarrer,
    publier: new PublierPlanningUseCase(prisma as any, { evaluer } as any, rosters as any, caches as any),
    depublier: new DepublierPlanningUseCase(prisma as any, { evaluer } as any, caches as any),
    lancer: new LancerTournoiUseCase(prisma as any, rosters as any, demarrer as any),
  };
}

const reponse = (e: unknown) => (e as ConflictException).getResponse() as Record<string, unknown>;

describe('PublierPlanningUseCase (spec cloture-2, C4)', () => {
  it('404 quand l’édition n’existe pas', async () => {
    const { publier, rosters } = monter({ edition: null });
    await expect(publier.execute(E, AUTEUR)).rejects.toBeInstanceOf(NotFoundException);
    expect(rosters.synchroniser).not.toHaveBeenCalled();
  });

  it('check-list complète : synchronise, puis publie (mise à jour conditionnelle), puis invalide les caches', async () => {
    const { publier, ordre, prisma, rosters } = monter({});
    const etat = await publier.execute(E, AUTEUR);

    expect(ordre).toEqual(['evaluer', 'synchroniser', 'updateMany', 'caches', 'evaluer']);
    expect(rosters.synchroniser).toHaveBeenCalledWith(E, AUTEUR);
    expect(prisma.inscEdition.updateMany).toHaveBeenCalledWith({
      where: { id: E, etape: 'CLOTUREE', affichagePlanningPublic: false },
      data: { affichagePlanningPublic: true },
    });
    expect(etat.editionId).toBe(E);
  });

  it('409 PUBLICATION_IMPOSSIBLE avec les lignes manquantes, sans rien écrire (CA3)', async () => {
    const { publier, ordre } = monter({
      etat: { publiable: false, manquantes: ['SAISON_ARCHIVEE', 'PLANNING_CONFIRME'] },
    });
    const erreur = await publier.execute(E, AUTEUR).catch((e: unknown) => e);

    expect(erreur).toBeInstanceOf(ConflictException);
    expect(reponse(erreur)).toMatchObject({
      statusCode: 409,
      code: 'PUBLICATION_IMPOSSIBLE',
      details: { manquantes: ['SAISON_ARCHIVEE', 'PLANNING_CONFIRME'], etape: 'CLOTUREE' },
    });
    expect(ordre).toEqual(['evaluer']);
  });

  it('409 PUBLICATION_IMPOSSIBLE hors CLOTUREE (publiable = false)', async () => {
    const { publier, rosters } = monter({
      edition: { etape: 'INSCRIPTIONS_OUVERTES', affichagePlanningPublic: false },
      etat: { etape: 'INSCRIPTIONS_OUVERTES', publiable: false, manquantes: [] },
    });
    const erreur = await publier.execute(E, AUTEUR).catch((e: unknown) => e);
    expect(reponse(erreur)).toMatchObject({ code: 'PUBLICATION_IMPOSSIBLE', details: { etape: 'INSCRIPTIONS_OUVERTES' } });
    expect(rosters.synchroniser).not.toHaveBeenCalled();
  });

  it('déjà publié : idempotent, sans resynchronisation ni écriture', async () => {
    const { publier, ordre } = monter({ edition: { etape: 'CLOTUREE', affichagePlanningPublic: true } });
    await publier.execute(E, AUTEUR);
    expect(ordre).toEqual(['evaluer']);
  });

  it('échec de la synchronisation : erreur propagée, rien n’est publié', async () => {
    const { publier, ordre } = monter({ synchroEchoue: true });
    await expect(publier.execute(E, AUTEUR)).rejects.toBeInstanceOf(ConflictException);
    expect(ordre).toEqual(['evaluer', 'synchroniser']);
  });

  it('course : publié entre-temps par un autre organisateur → état rendu, sans erreur', async () => {
    const { publier, ordre } = monter({
      count: 0,
      relue: { etape: 'CLOTUREE', affichagePlanningPublic: true },
    });
    await expect(publier.execute(E, AUTEUR)).resolves.toMatchObject({ editionId: E });
    expect(ordre).toEqual(['evaluer', 'synchroniser', 'updateMany', 'caches', 'evaluer']);
  });

  it('course : étape changée entre-temps → 409, caches non invalidés', async () => {
    const { publier, caches } = monter({
      count: 0,
      relue: { etape: 'INSCRIPTIONS_OUVERTES', affichagePlanningPublic: false },
    });
    const erreur = await publier.execute(E, AUTEUR).catch((e: unknown) => e);
    expect(reponse(erreur)).toMatchObject({
      code: 'PUBLICATION_IMPOSSIBLE',
      details: { manquantes: [], etape: 'INSCRIPTIONS_OUVERTES' },
    });
    expect(caches.invaliderTout).not.toHaveBeenCalled();
  });
});

describe('DepublierPlanningUseCase (spec cloture-2, C5)', () => {
  it('404 quand l’édition n’existe pas', async () => {
    const { depublier } = monter({ edition: null });
    await expect(depublier.execute(E)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('CLOTUREE : remet le drapeau à false, invalide les caches et rend l’état', async () => {
    const { depublier, ordre, prisma } = monter({ edition: { etape: 'CLOTUREE', affichagePlanningPublic: true } });
    await depublier.execute(E);
    expect(prisma.inscEdition.updateMany).toHaveBeenCalledWith({
      where: { id: E, etape: 'CLOTUREE' },
      data: { affichagePlanningPublic: false },
    });
    expect(ordre).toEqual(['updateMany', 'caches', 'evaluer']);
  });

  it('409 DEPUBLICATION_IMPOSSIBLE hors CLOTUREE (ex. tournoi lancé)', async () => {
    const { depublier, caches } = monter({
      edition: { etape: 'TOURNOI_DEMARRE', affichagePlanningPublic: true },
      count: 0,
    });
    const erreur = await depublier.execute(E).catch((e: unknown) => e);
    expect(reponse(erreur)).toMatchObject({
      code: 'DEPUBLICATION_IMPOSSIBLE',
      details: { etape: 'TOURNOI_DEMARRE' },
    });
    expect(caches.invaliderTout).not.toHaveBeenCalled();
  });
});

describe('LancerTournoiUseCase (spec cloture-2, G1 / C6)', () => {
  it('404 quand l’édition n’existe pas', async () => {
    const { lancer, demarrer } = monter({ edition: null });
    await expect(lancer.execute(E, AUTEUR)).rejects.toBeInstanceOf(NotFoundException);
    expect(demarrer.execute).not.toHaveBeenCalled();
  });

  it('CLOTUREE non publiée : 409 PLANNING_NON_PUBLIE, ni synchronisation ni lancement (CA6)', async () => {
    const { lancer, ordre } = monter({ edition: { etape: 'CLOTUREE', affichagePlanningPublic: false } });
    const erreur = await lancer.execute(E, AUTEUR).catch((e: unknown) => e);
    expect(reponse(erreur)).toMatchObject({
      statusCode: 409,
      code: 'PLANNING_NON_PUBLIE',
      message: "Publiez d'abord le planning.",
    });
    expect(ordre).toEqual([]);
  });

  it('CLOTUREE publiée : resynchronise les joueurs PUIS lance (CA6)', async () => {
    const { lancer, ordre, rosters } = monter({ edition: { etape: 'CLOTUREE', affichagePlanningPublic: true } });
    await expect(lancer.execute(E, AUTEUR)).resolves.toMatchObject({ etape: 'TOURNOI_DEMARRE' });
    expect(ordre).toEqual(['synchroniser', 'demarrer']);
    expect(rosters.synchroniser).toHaveBeenCalledWith(E, AUTEUR);
  });

  it('échec de la synchronisation : rien ne change (pas de lancement)', async () => {
    const { lancer, demarrer } = monter({
      edition: { etape: 'CLOTUREE', affichagePlanningPublic: true },
      synchroEchoue: true,
    });
    await expect(lancer.execute(E, AUTEUR)).rejects.toBeInstanceOf(ConflictException);
    expect(demarrer.execute).not.toHaveBeenCalled();
  });

  it('autre étape : délègue directement à DemarrerTournoiUseCase (qui garde son 400), sans synchroniser', async () => {
    const { lancer, ordre } = monter({ edition: { etape: 'INSCRIPTIONS_OUVERTES', affichagePlanningPublic: false } });
    await lancer.execute(E, AUTEUR);
    expect(ordre).toEqual(['demarrer']);
  });
});
