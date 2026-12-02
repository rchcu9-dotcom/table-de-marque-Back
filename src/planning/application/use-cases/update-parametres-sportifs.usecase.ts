import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InscriptionPrismaService } from '@/inscription/infrastructure/persistence/inscription-prisma.service';
import { UpdateParametresSportifsDto } from '../dto/update-parametres-sportifs.dto';
import { GetParametresSportifsUseCase } from './get-parametres-sportifs.usecase';
import { ParametresSportifs } from '../../domain/entities/parametres-sportifs.entity';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';
import { dureePenaliteValide } from '@/table-de-marque/application/services/regles-match.service';

@Injectable()
export class UpdateParametresSportifsUseCase {
  constructor(
    private readonly inscriptionPrisma: InscriptionPrismaService,
    private readonly getParametresSportifs: GetParametresSportifsUseCase,
    private readonly editionVerrou: EditionVerrouService,
  ) {}

  async execute(
    editionId: number,
    dto: UpdateParametresSportifsDto,
  ): Promise<ParametresSportifs> {
    // Formule sportive figée au lancement du tournoi (404 si l'édition n'existe pas).
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    const {
      delaiMinActivite,
      reglesTieBreak,
      dureesPenaliteSecondes,
      ...reste
    } = dto;
    const durees =
      dureesPenaliteSecondes === undefined
        ? []
        : await this.validerDureesPenalite(dureesPenaliteSecondes);

    // Mêmes règles que la saisie (table de marque) ; écrites sous le verrou de la formule.
    for (const [typePenaliteCode, dureeSecondes] of durees) {
      await this.inscriptionPrisma.matchTypePenaliteEdition.upsert({
        where: { editionId_typePenaliteCode: { editionId, typePenaliteCode } },
        create: { editionId, typePenaliteCode, dureeSecondes },
        update: { dureeSecondes },
      });
    }

    await this.inscriptionPrisma.inscEdition.update({
      where: { id: editionId },
      data: {
        ...reste,
        ...(delaiMinActivite !== undefined && {
          delaiMinActivite: delaiMinActivite ?? Prisma.JsonNull,
        }),
        ...(reglesTieBreak !== undefined && {
          reglesTieBreak: reglesTieBreak ?? Prisma.JsonNull,
        }),
      },
    });

    return this.getParametresSportifs.execute(editionId);
  }

  private async validerDureesPenalite(
    durees: Record<string, number>,
  ): Promise<[string, number][]> {
    const codes = new Set(
      (
        await this.inscriptionPrisma.matchTypePenalite.findMany({
          select: { code: true },
        })
      ).map((t) => t.code),
    );
    const entrees = Object.entries(durees);
    for (const [code, secondes] of entrees) {
      if (!codes.has(code)) {
        throw new BadRequestException(`Type de pénalité inconnu : ${code}`);
      }
      if (typeof secondes !== 'number' || !dureePenaliteValide(secondes)) {
        throw new BadRequestException(
          `Durée de pénalité invalide pour ${code} : de 30 à 1200 s, par pas de 30 s.`,
        );
      }
    }
    return entrees;
  }
}
