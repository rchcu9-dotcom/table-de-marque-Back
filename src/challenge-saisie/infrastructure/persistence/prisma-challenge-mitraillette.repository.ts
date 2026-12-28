import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { lireGardiensMitraillette } from '@/infrastructure/persistence/mysql/challenge-mitraillette.mapping';
import { ATELIER_MITRAILLETTE } from '@/domain/challenge/services/mitraillette';
import {
  ChallengeMitrailletteRepository,
  type GardienMitrailletteEquipe,
} from '../../domain/repositories/challenge-mitraillette.repository';

@Injectable()
export class PrismaChallengeMitrailletteRepository extends ChallengeMitrailletteRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  listerGardiens(editionId: number): Promise<GardienMitrailletteEquipe[]> {
    return lireGardiensMitraillette(this.prisma, editionId);
  }

  async enregistrerButs(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    buts: number;
    saisiPar: number;
  }): Promise<{ saisieId: number }> {
    return this.prisma.$transaction(async (tx) => {
      const avant = await tx.taJoueur.findUnique({
        where: { id: cmd.taJoueurId },
        select: { gardienNbBut: true },
      });
      await tx.taJoueur.update({
        where: { id: cmd.taJoueurId },
        data: { gardienNbBut: cmd.buts },
      });
      const trace = await tx.challengeSaisie.create({
        data: {
          editionId: cmd.editionId,
          taJoueurId: cmd.taJoueurId,
          taEquipeId: cmd.taEquipeId,
          atelier: ATELIER_MITRAILLETTE,
          nature: 'RESULTAT',
          detailsJson: JSON.stringify({ buts: cmd.buts, avant: avant ?? {} }),
          saisiPar: cmd.saisiPar,
        },
        select: { id: true },
      });
      return { saisieId: trace.id };
    });
  }
}
