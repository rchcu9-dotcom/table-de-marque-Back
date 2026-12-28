import { Injectable, Logger } from '@nestjs/common';
import {
  ChallengeMitrailletteReader,
  type EtatMitraillettePublic,
} from '@/domain/challenge/repositories/challenge-mitraillette.reader';
import { penaliteOuDefaut } from '@/challenge-saisie/domain/atelier-saisie';
import { PrismaService } from './prisma.service';
import { lireGardiensMitraillette } from './challenge-mitraillette.mapping';

@Injectable()
export class MySqlChallengeMitrailletteReader extends ChallengeMitrailletteReader {
  private readonly logger = new Logger(MySqlChallengeMitrailletteReader.name);
  /** Un seul avertissement : le polling relit en boucle. */
  private signale = false;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async lireEtat(): Promise<EtatMitraillettePublic | null> {
    try {
      // Même règle que EditionResolverService.getEditionActive().
      const edition = await this.prisma.inscEdition.findFirst({
        where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (!edition) return null;
      const [gardiens, penaliteButS] = await Promise.all([
        lireGardiensMitraillette(this.prisma, edition.id),
        this.penaliteBut(edition.id),
      ]);
      return { gardiens, penaliteButS };
    } catch (err) {
      if (!this.signale) {
        this.signale = true;
        this.logger.warn(
          `Lecture de la mitraillette impossible (migration challenge_saisies absente ?) : ${String(err)}`,
        );
      }
      return null;
    }
  }

  /** Colonne hors modèle Prisma (voir schema.prisma) ; absente ou NULL : défaut. */
  private async penaliteBut(editionId: number): Promise<number> {
    try {
      const rows = await this.prisma.$queryRaw<
        { but: number | bigint | null }[]
      >`
        SELECT challenge_penalite_but_s AS but
        FROM insc_editions WHERE id = ${editionId}
      `;
      return penaliteOuDefaut(rows[0]?.but);
    } catch {
      return penaliteOuDefaut(null);
    }
  }
}
