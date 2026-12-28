import { Logger } from '@nestjs/common';
import { MySqlChallengeFinalesVitesseReader } from '@/infrastructure/persistence/mysql/mysql-challenge-finales-vitesse.reader';
import { MySqlChallengeMitrailletteReader } from '@/infrastructure/persistence/mysql/mysql-challenge-mitraillette.reader';
import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — la lecture publique ne lève jamais (Arch A5).
const modele = (lignes: unknown[] = []) => ({ findMany: jest.fn().mockResolvedValue(lignes) });
const joueur = (id: number, p: object = {}) => ({
  id, equipeId: 10, numero: id, position: 'G', nom: `N${id}`, prenom: 'P', gardienTimeAtelier: 20_000, gardienTimeVitesse: 11_000, timeVitesse: 0, ...p,
});

function monter(joueurs: unknown[] = [joueur(1)]) {
  const prisma = {
    inscEdition: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) },
    taJoueur: modele(joueurs),
    taEquipe: modele([{ id: 10, equipe: 'Rennes' }]),
    challengeSaisie: modele(),
    challengeFinaleTirage: modele(),
    challengeFinaleArrivee: modele(),
    $queryRaw: jest.fn().mockResolvedValue([{ but: 4n }]),
  };
  const service = prisma as unknown as PrismaService;
  return { prisma, reader: new MySqlChallengeMitrailletteReader(service), finales: new MySqlChallengeFinalesVitesseReader(service) };
}

describe('MySqlChallengeMitrailletteReader', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('tous les gardiens et eux seuls, état tiré de la trace, pénalité de l’édition', async () => {
    const { prisma, reader } = monter([
      joueur(1), joueur(2, { gardienTimeAtelier: 0, equipeId: 99 }), joueur(3, { position: 'ATT' }),
    ]);
    prisma.challengeSaisie.findMany.mockResolvedValue([
      { id: 1, taJoueurId: 1, nature: 'RESULTAT', annuleId: null, detailsJson: '{"buts":0}' },
    ]);
    const e = await reader.lireEtat();
    expect(e!.penaliteButS).toBe(4);
    expect(e!.gardiens.map((g) => [g.taJoueurId, g.equipeNom, g.tempsGammesMs, g.etat])).toEqual([
      [1, 'Rennes', 20_000, { statut: 'SAISI', buts: 0 }],
      [2, 'Équipe 99', null, { statut: 'A_PASSER' }],
    ]);
    expect(prisma.challengeSaisie.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { editionId: 3, atelier: 'gardien_mitraillette' } }),
    );
  });

  it('pénalité illisible ou vide : 5 s par défaut', async () => {
    const { prisma, reader } = monter();
    prisma.$queryRaw.mockRejectedValueOnce(new Error('Unknown column'));
    expect((await reader.lireEtat())!.penaliteButS).toBe(5);
    prisma.$queryRaw.mockResolvedValueOnce([{ but: null }]);
    expect((await reader.lireEtat())!.penaliteButS).toBe(5);
  });

  it('sans édition active : null ; table absente : null et un seul avertissement', async () => {
    const { prisma, reader } = monter();
    prisma.inscEdition.findFirst.mockResolvedValueOnce(null);
    expect(await reader.lireEtat()).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    prisma.challengeSaisie.findMany.mockRejectedValue(new Error("Table doesn't exist"));
    expect(await reader.lireEtat()).toBeNull();
    expect(await reader.lireEtat()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('finales : la discipline gardiens lit GARDIEN_TIME_VITESSE et ses propres lignes', async () => {
    const { prisma, finales } = monter([joueur(1), joueur(2, { gardienTimeVitesse: 0 }), joueur(3, { position: 'ATT', timeVitesse: 12_000 })]);
    const e = await finales.lireEtat('vitesse_gardiens');
    expect(e!.candidats).toEqual([{ taJoueurId: 1, taEquipeId: 10, numero: 1, prenom: 'P', nom: 'N1', tempsJ1Ms: 11_000 }]);
    const where = { editionId: 3, discipline: 'vitesse_gardiens' };
    expect(prisma.challengeFinaleTirage.findMany).toHaveBeenCalledWith({ where });
    expect(prisma.challengeFinaleArrivee.findMany).toHaveBeenCalledWith({ where });
  });
});
