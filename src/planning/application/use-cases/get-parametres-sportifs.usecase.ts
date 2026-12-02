import { Injectable, NotFoundException } from '@nestjs/common';
import { InscriptionPrismaService } from '@/inscription/infrastructure/persistence/inscription-prisma.service';
import { ParametresSportifs } from '../../domain/entities/parametres-sportifs.entity';
import { FormatPhaseFinale } from '../../domain/enums/format-phase-finale.enum';
import {
  MatriceDelaiMinActivite,
  ReglesTieBreak,
} from '../../domain/entities/parametres-sportifs.entity';

@Injectable()
export class GetParametresSportifsUseCase {
  constructor(private readonly inscriptionPrisma: InscriptionPrismaService) {}

  async execute(editionId: number): Promise<ParametresSportifs> {
    const [edition, types, reglages] = await Promise.all([
      this.inscriptionPrisma.inscEdition.findUnique({
        where: { id: editionId },
      }),
      this.inscriptionPrisma.matchTypePenalite.findMany({
        where: { actif: true },
        orderBy: { dureeMinutesDefaut: 'asc' },
      }),
      this.inscriptionPrisma.matchTypePenaliteEdition.findMany({
        where: { editionId },
      }),
    ]);
    if (!edition) {
      throw new NotFoundException(`Édition ${editionId} introuvable`);
    }

    // Réglage de l'édition, sinon défaut du type (duree_minutes_defaut × 60).
    const reglageParCode = new Map<string, number>(
      reglages.map((r) => [r.typePenaliteCode, r.dureeSecondes]),
    );
    const dureesPenaliteSecondes: Record<string, number> = {};
    for (const t of types) {
      dureesPenaliteSecondes[t.code] =
        reglageParCode.get(t.code) ?? t.dureeMinutesDefaut * 60;
    }

    return new ParametresSportifs(
      edition.id,
      edition.dureeSurfacageMin,
      edition.dureeMatchPouleMin,
      edition.dureeMatchFinalMin,
      edition.dureeInterMatchMin ?? null,
      (edition.delaiMinActivite as MatriceDelaiMinActivite | null) ?? null,
      edition.nbPatinoires ?? null,
      edition.nbPoules ?? null,
      edition.nbEquipesParPoule ?? null,
      edition.nbEquipesQualifieesParPoule ?? null,
      (edition.formatPhaseFinale as FormatPhaseFinale | null) ?? null,
      (edition.reglesTieBreak as ReglesTieBreak | null) ?? null,
      edition.nbPlacesMax,
      dureesPenaliteSecondes,
      edition.surfacageTousLesNMatchs ?? null,
      edition.surfacageAvantFinale ?? false,
      edition.delaiClotureClassementMin ?? null,
    );
  }
}
