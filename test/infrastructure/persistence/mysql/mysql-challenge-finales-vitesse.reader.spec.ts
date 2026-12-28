import { Logger } from '@nestjs/common';
import { MySqlChallengeFinalesVitesseReader } from '@/infrastructure/persistence/mysql/mysql-challenge-finales-vitesse.reader';
import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — la lecture publique ne lève jamais (Arch A5).
const modele = (lignes: unknown[] = []) => ({ findMany: jest.fn().mockResolvedValue(lignes) });
const joueur = { id: 1, equipeId: 10, numero: 4, position: 'ATT', nom: 'Durand', prenom: 'Zoé', timeVitesse: 12_000 };

function monter() {
  const prisma = {
    inscEdition: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) },
    challengeFinaleTirage: modele(),
    challengeFinaleArrivee: modele(),
    taJoueur: modele([joueur]),
    taEquipe: modele([{ id: 10, equipe: 'Rennes' }]),
    creneauActivite: modele(),
  };
  return { prisma, reader: new MySqlChallengeFinalesVitesseReader(prisma as unknown as PrismaService) };
}

describe('MySqlChallengeFinalesVitesseReader', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('lireEtat : édition active, discipline vitesse_joueurs, candidats et équipes', async () => {
    const { prisma, reader } = monter();
    const e = await reader.lireEtat();
    expect(e).toMatchObject({ editionId: 3, tirage: [], resultats: [], candidats: [{ taJoueurId: 1, tempsJ1Ms: 12_000 }] });
    expect(e!.equipes.get(10)).toBe('Rennes');
    const where = { editionId: 3, discipline: 'vitesse_joueurs' };
    expect(prisma.challengeFinaleTirage.findMany).toHaveBeenCalledWith({ where });
    expect(prisma.challengeFinaleArrivee.findMany).toHaveBeenCalledWith({ where });
    expect(prisma.inscEdition.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } } }));
  });

  it('null sans édition active, ou sans tirage ni candidat', async () => {
    const a = monter();
    a.prisma.inscEdition.findFirst.mockResolvedValue(null);
    expect(await a.reader.lireEtat()).toBeNull();
    expect(await a.reader.lireCreneauxChallenge()).toEqual([]);
    const b = monter();
    b.prisma.taJoueur.findMany.mockResolvedValue([{ ...joueur, timeVitesse: 0 }]);
    expect(await b.reader.lireEtat()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('table absente : null, un seul avertissement malgré les relectures', async () => {
    const { prisma, reader } = monter();
    prisma.challengeFinaleTirage.findMany.mockRejectedValue(new Error("Table doesn't exist"));
    expect(await reader.lireEtat()).toBeNull();
    expect(await reader.lireEtat()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('créneaux de l’agenda, sans équipe compris ; [] en cas d’erreur', async () => {
    const { prisma, reader } = monter();
    const debut = new Date('2027-05-23T09:00:00Z');
    prisma.creneauActivite.findMany.mockResolvedValue([{ heureDebut: debut, activite: { label: 'Challenge – quarts' } }]);
    expect(await reader.lireCreneauxChallenge()).toEqual([{ debut, activiteLabel: 'Challenge – quarts' }]);
    expect(prisma.creneauActivite.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { editionId: 3 } }));
    prisma.creneauActivite.findMany.mockRejectedValue(new Error('db'));
    expect(await reader.lireCreneauxChallenge()).toEqual([]);
  });
});
