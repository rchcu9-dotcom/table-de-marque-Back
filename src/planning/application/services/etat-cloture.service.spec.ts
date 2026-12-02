import { NotFoundException } from '@nestjs/common';
import { EtatClotureService } from './etat-cloture.service';

const EDITION = 7;

function monter(
  options: {
    edition?: { id: number; etape: string; affichagePlanningPublic: boolean } | null;
    statuts?: string[];
    parametres?: Partial<{ nbPatinoires: number | null; nbPoules: number | null; nbEquipesParPoule: number | null; nbPlacesMax: number }>;
    phases?: unknown[];
    places?: number;
    resolution?: { equipes: unknown[]; nbFictif: number };
    journal?: { statut: string; synchroAt: Date | null }[];
    compteurs?: Record<string, number>;
    confirmation?: { confirmedAt: Date; nbMatchsCrees: number; forcageEquipesFictives: boolean } | null;
    jours?: Date[];
  } = {},
) {
  const nbPlaces = options.places ?? 4;
  const phases = options.phases ?? [{ id: 1, ordre: 1 }];
  const graphe = {
    phases,
    groupes: [
      {
        id: 10,
        phaseId: 1,
        ordre: 1,
        places: Array.from({ length: nbPlaces }, (_, i) => ({ id: 100 + i, origine: 'ALIAS', position: i })),
      },
    ],
  };
  const prisma = {
    inscEdition: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          options.edition === undefined
            ? { id: EDITION, etape: 'CLOTUREE', affichagePlanningPublic: false }
            : options.edition,
        ),
    },
    inscInscription: {
      findMany: jest
        .fn()
        .mockResolvedValue((options.statuts ?? ['DOSSIER_COMPLET', 'DOSSIER_EN_COURS', 'PAIEMENT_ATTENDU']).map((statut) => ({ statut }))),
    },
  };
  const getParametresSportifs = {
    execute: jest.fn().mockResolvedValue({
      nbPatinoires: 1,
      nbPoules: 1,
      nbEquipesParPoule: 4,
      nbPlacesMax: 4,
      ...options.parametres,
    }),
  };
  const equipesSimulation = {
    resoudre: jest.fn().mockResolvedValue(options.resolution ?? { equipes: [{}, {}, {}, {}], nbFictif: 0 }),
  };
  const basculeRepo = {
    journal: jest.fn().mockResolvedValue(options.journal ?? []),
  };
  const saisonRepo = {
    compteurs: jest.fn().mockResolvedValue(options.compteurs ?? { ta_equipes: 4, ta_joueurs: 60 }),
  };
  const confirmations = {
    derniere: jest.fn().mockResolvedValue(options.confirmation ?? null),
  };
  const jours = {
    findByEdition: jest.fn().mockResolvedValue((options.jours ?? []).map((date) => ({ date }))),
  };
  const grapheRepo = { getGraphe: jest.fn().mockResolvedValue(graphe) };

  const service = new EtatClotureService(
    prisma as any,
    getParametresSportifs as any,
    equipesSimulation as any,
    basculeRepo as any,
    saisonRepo as any,
    confirmations as any,
    jours as any,
    grapheRepo as any,
  );
  return { service, prisma, equipesSimulation, grapheRepo, basculeRepo, confirmations };
}

const ligne = (etat: { lignes: { cle: string }[] }, cle: string) =>
  etat.lignes.find((l) => l.cle === cle) as any;

describe('EtatClotureService', () => {
  it("404 quand l'édition n'existe pas, sans autre lecture", async () => {
    const { service, grapheRepo } = monter({ edition: null });
    await expect(service.evaluer(EDITION)).rejects.toBeInstanceOf(NotFoundException);
    expect(grapheRepo.getGraphe).not.toHaveBeenCalled();
  });

  it('édition sans bascule : lignes 3 à 5 à faire, identité de l’édition dans la réponse', async () => {
    const { service } = monter();
    const etat = await service.evaluer(EDITION);

    expect(etat).toMatchObject({
      editionId: EDITION,
      etape: 'CLOTUREE',
      affichagePlanningPublic: false,
      publiable: false,
      manquantes: ['SAISON_ARCHIVEE', 'EQUIPES_JOUEURS_SITE', 'PLANNING_CONFIRME'],
    });
    expect(etat.lignes).toHaveLength(6);
  });

  it('compte les candidatures de l’édition (ligne 1)', async () => {
    const { service, prisma } = monter();
    const etat = await service.evaluer(EDITION);

    expect(prisma.inscInscription.findMany).toHaveBeenCalledWith({
      where: { editionId: EDITION },
      select: { statut: true },
    });
    expect(ligne(etat, 'EQUIPES_INSCRITES').details).toEqual({
      retenues: 2,
      nbPlacesMax: 4,
      dossiersComplets: 1,
      paiementsAttendus: 1,
    });
  });

  it('check-list complète : publiable, détails des lignes 4 et 5 (CA2)', async () => {
    const { service } = monter({
      journal: [
        { statut: 'ABANDONNEE', synchroAt: new Date('2027-03-01T08:00:00.000Z') },
        { statut: 'TERMINEE', synchroAt: new Date('2027-04-01T10:00:00.000Z') },
      ],
      confirmation: {
        confirmedAt: new Date('2027-04-02T09:00:00.000Z'),
        nbMatchsCrees: 12,
        forcageEquipesFictives: false,
      },
      jours: [new Date('2027-05-17T00:00:00.000Z'), new Date('2027-05-15T00:00:00.000Z')],
    });

    const etat = await service.evaluer(EDITION);

    expect(etat.publiable).toBe(true);
    expect(ligne(etat, 'EQUIPES_JOUEURS_SITE').details).toEqual({
      nbEquipes: 4,
      nbJoueurs: 60,
      // La bascule abandonnée est ignorée, même pour la date.
      synchroLe: '2027-04-01T10:00:00.000Z',
    });
    expect(ligne(etat, 'PLANNING_CONFIRME').details).toMatchObject({
      nbMatchs: 12,
      confirmeLe: '2027-04-02T09:00:00.000Z',
      du: '2027-05-15',
      au: '2027-05-17',
    });
  });

  it('date de synchronisation : la plus récente des bascules non abandonnées', async () => {
    const { service } = monter({
      journal: [
        { statut: 'TERMINEE', synchroAt: new Date('2027-04-01T10:00:00.000Z') },
        { statut: 'EQUIPES_SYNCHRONISEES', synchroAt: new Date('2027-04-05T10:00:00.000Z') },
        { statut: 'ABANDONNEE', synchroAt: new Date('2027-04-09T10:00:00.000Z') },
      ],
    });
    const etat = await service.evaluer(EDITION);
    expect(ligne(etat, 'EQUIPES_JOUEURS_SITE').details.synchroLe).toBe('2027-04-05T10:00:00.000Z');
  });

  it('ligne 2 : résout les équipes sur le graphe et compte les places de phase 1', async () => {
    const { service, equipesSimulation } = monter({
      places: 4,
      resolution: { equipes: [{}, {}, {}, {}], nbFictif: 1 },
    });
    const etat = await service.evaluer(EDITION);

    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(EDITION, 4, expect.objectContaining({ phases: expect.any(Array) }));
    expect(ligne(etat, 'FORMULE_POULES')).toMatchObject({
      fait: false,
      details: { places: 4, affectees: 3, fictives: 1 },
    });
  });

  it('ligne 2 sans graphe (moteur legacy) : résolution sans graphe', async () => {
    const { service, equipesSimulation } = monter({
      phases: [],
      resolution: { equipes: [{}, {}], nbFictif: 0 },
    });
    const etat = await service.evaluer(EDITION);

    expect(equipesSimulation.resoudre).toHaveBeenCalledWith(EDITION, 4, null);
    expect(ligne(etat, 'FORMULE_POULES')).toMatchObject({
      fait: true,
      details: { avecGraphe: false, places: 2 },
    });
  });

  it('ligne 2 : paramètres sportifs incomplets', async () => {
    const { service } = monter({ parametres: { nbPoules: null } });
    const etat = await service.evaluer(EDITION);
    expect(ligne(etat, 'FORMULE_POULES').fait).toBe(false);
  });

  it('lit le graphe sans passer par la migration lazy (un GET n’écrit rien)', async () => {
    const { service, grapheRepo, basculeRepo, confirmations } = monter();
    await service.evaluer(EDITION);
    expect(grapheRepo.getGraphe).toHaveBeenCalledWith(EDITION);
    expect(basculeRepo.journal).toHaveBeenCalledWith(EDITION);
    expect(confirmations.derniere).toHaveBeenCalledWith(EDITION);
  });

  it('comptes absents de compteurs() : 0', async () => {
    const { service } = monter({ compteurs: {} });
    const etat = await service.evaluer(EDITION);
    expect(ligne(etat, 'EQUIPES_JOUEURS_SITE').details).toMatchObject({ nbEquipes: 0, nbJoueurs: 0 });
  });

  it('planning publié : ligne 6 faite', async () => {
    const { service } = monter({
      edition: { id: EDITION, etape: 'CLOTUREE', affichagePlanningPublic: true },
    });
    const etat = await service.evaluer(EDITION);
    expect(etat.affichagePlanningPublic).toBe(true);
    expect(ligne(etat, 'PLANNING_PUBLIE').fait).toBe(true);
  });
});
