import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { PrismaChallengeFinalesRepository } from './prisma-challenge-finales.repository';
import { PrismaChallengeMitrailletteRepository } from './prisma-challenge-mitraillette.repository';
import { PrismaChallengeSaisieRepository } from './prisma-challenge-saisie.repository';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — écritures (Arch A1, A3).
function monter() {
  const modele = () => ({
    findMany: jest.fn().mockResolvedValue([]),
    findUnique: jest.fn(),
    update: jest.fn(),
    create: jest.fn().mockResolvedValue({ id: 77 }),
    createMany: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn().mockResolvedValue(1),
  });
  const tx = {
    taJoueur: modele(),
    taEquipe: modele(),
    challengeSaisie: modele(),
    challengeFinaleTirage: modele(),
    challengeFinaleArrivee: modele(),
  };
  const prisma = {
    ...tx,
    $transaction: jest.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  return { tx, prisma, service: prisma as unknown as PrismaService };
}
const joueur = (id: number, p: object = {}) => ({
  id,
  equipeId: 10,
  numero: id,
  position: 'G',
  nom: `N${id}`,
  prenom: 'P',
  timeVitesse: 0,
  gardienTimeVitesse: 11_000,
  ...p,
});

describe('PrismaChallengeMitrailletteRepository', () => {
  const cmd = {
    editionId: 3,
    taJoueurId: 1,
    taEquipeId: 10,
    buts: 4,
    saisiPar: 5,
  };

  it('une transaction : copie dans GARDIEN_NB_BUT et trace avec la valeur d’avant', async () => {
    const { tx, prisma, service } = monter();
    tx.taJoueur.findUnique.mockResolvedValue({ gardienNbBut: 2 });
    expect(
      await new PrismaChallengeMitrailletteRepository(service).enregistrerButs(
        cmd,
      ),
    ).toEqual({ saisieId: 77 });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.taJoueur.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { gardienNbBut: 4 },
    });
    expect(tx.challengeSaisie.create).toHaveBeenCalledWith({
      data: {
        editionId: 3,
        taJoueurId: 1,
        taEquipeId: 10,
        atelier: 'gardien_mitraillette',
        nature: 'RESULTAT',
        detailsJson: '{"buts":4,"avant":{"gardienNbBut":2}}',
        saisiPar: 5,
      },
      select: { id: true },
    });
  });

  it('listerGardiens : un GARDIEN_NB_BUT à 0 sans trace reste « à passer »', async () => {
    const { tx, service } = monter();
    tx.taJoueur.findMany.mockResolvedValue([
      joueur(1, { gardienTimeAtelier: 20_000, gardienNbBut: 0 }),
    ]);
    const [g] = await new PrismaChallengeMitrailletteRepository(
      service,
    ).listerGardiens(3);
    expect(g).toMatchObject({ taJoueurId: 1, etat: { statut: 'A_PASSER' } });
  });

  it('annulation : GARDIEN_NB_BUT restauré', async () => {
    const { tx, service } = monter();
    await new PrismaChallengeSaisieRepository(service).annulerSaisie({
      saisie: {
        id: 77,
        editionId: 3,
        taJoueurId: 1,
        taEquipeId: 10,
        atelier: 'gardien_mitraillette',
        nature: 'RESULTAT',
        saisiLe: new Date(0),
        tempsMs: null,
        details: null,
      },
      restaurer: { gardienNbBut: 2 },
      saisiPar: 6,
    });
    expect(tx.taJoueur.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { gardienNbBut: 2 },
    });
  });
});

describe('PrismaChallengeFinalesRepository : gardiens', () => {
  const discipline = 'vitesse_gardiens' as const;

  it('candidats : gardiens dont la vitesse J1 est saisie', async () => {
    const { tx, service } = monter();
    tx.taJoueur.findMany.mockResolvedValue([
      joueur(1),
      joueur(2, { gardienTimeVitesse: 0 }),
      joueur(3, { position: 'ATT', timeVitesse: 12_000 }),
    ]);
    const c = await new PrismaChallengeFinalesRepository(
      service,
    ).lireCandidatsJ1(discipline);
    expect(c.map((x) => [x.taJoueurId, x.tempsJ1Ms])).toEqual([[1, 11_000]]);
  });

  it('équipes : seulement celles qui ont un gardien', async () => {
    const { tx, service } = monter();
    tx.taEquipe.findMany.mockResolvedValue([
      { id: 10, equipe: 'Rennes' },
      { id: 11, equipe: 'Brest' },
    ]);
    tx.taJoueur.findMany.mockResolvedValue([
      joueur(1),
      joueur(2, { equipeId: 11, position: 'ATT' }),
    ]);
    const e = await new PrismaChallengeFinalesRepository(service).lireEquipes(
      discipline,
    );
    expect(e).toEqual([{ taEquipeId: 10, nom: 'Rennes' }]);
  });

  it('valider puis rouvrir : trace « vitesse_finale_gardiens », jamais celle des joueurs', async () => {
    const { tx, service } = monter();
    const repo = new PrismaChallengeFinalesRepository(service);
    await repo.validerCourse({
      editionId: 3,
      discipline,
      tour: 'DF',
      numero: 1,
      saisiPar: 5,
      tirageAFiger: null,
      arrivees: [
        {
          taJoueurId: 1,
          taEquipeId: 10,
          couloir: 1,
          place: 1,
          abandon: false,
        },
      ],
    });
    const appel = (m: jest.Mock) =>
      (m.mock.calls as { data: unknown[] }[][]).at(-1)![0].data[0];
    expect(appel(tx.challengeFinaleArrivee.createMany)).toMatchObject({
      discipline,
      tour: 'DF',
    });
    expect(appel(tx.challengeSaisie.createMany)).toMatchObject({
      atelier: 'vitesse_finale_gardiens',
    });

    tx.challengeFinaleArrivee.findMany.mockResolvedValue([{ taJoueurId: 1 }]);
    tx.challengeSaisie.findMany.mockResolvedValue([
      {
        id: 8,
        taJoueurId: 1,
        taEquipeId: 10,
        nature: 'RESULTAT',
        annuleId: null,
        detailsJson: '{"tour":"DF","numero":1}',
      },
    ]);
    await repo.rouvrirCourses({
      editionId: 3,
      discipline,
      saisiPar: 6,
      cause: { tour: 'DF', numero: 1 },
      courses: [{ tour: 'DF', numero: 1 }],
    });
    expect(tx.challengeSaisie.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          atelier: 'vitesse_finale_gardiens',
        }) as object,
      }),
    );
    expect(appel(tx.challengeSaisie.createMany)).toMatchObject({
      nature: 'ANNULATION',
      annuleId: 8,
      atelier: 'vitesse_finale_gardiens',
    });
    expect(tx.challengeFinaleArrivee.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ discipline }) as object,
    });
  });
});
