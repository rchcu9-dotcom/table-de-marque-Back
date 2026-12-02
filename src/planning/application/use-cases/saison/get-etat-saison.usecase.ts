import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { SaisonTaGuardService } from '../../services/saison-ta-guard.service';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import { SaisonTaRepository } from '../../../domain/repositories/saison-ta.repository';
import { EtatSaisonTaDto } from '../../dto/saison/etat-saison-ta.dto';
import { toBasculeSaisonDto } from '../../dto/saison/bascule-saison.dto';
import { evaluerBascule } from './bascule-preconditions';

/** GET /planning/:editionId/saison/etat : lecture seule, jamais de 409 (B3). */
@Injectable()
export class GetEtatSaisonUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly editions: EditionResolverService,
    private readonly guard: SaisonTaGuardService,
    private readonly basculeRepo: BasculeSaisonRepository,
    private readonly saisonRepo: SaisonTaRepository,
  ) {}

  async execute(editionId: number): Promise<EtatSaisonTaDto> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { id: true, etape: true },
    });
    if (!edition)
      throw new NotFoundException(`Édition ${editionId} introuvable`);

    const [diagnostic, enCours, editionActiveId, compteurs, derniere] =
      await Promise.all([
        this.guard.diagnostiquer(editionId),
        this.basculeRepo.enCours(),
        this.editions
          .getEditionActive()
          .then((e) => e.id)
          .catch(() => null),
        this.saisonRepo.compteurs(),
        this.basculeRepo.derniereTerminee(),
      ]);

    const precondition = evaluerBascule({
      editionId,
      etapeEdition: edition.etape,
      editionActiveId,
      enCours,
      editionProprietaireId: derniere?.editionId ?? null,
    });

    return {
      ...diagnostic,
      etapeEdition: edition.etape,
      editionActiveId,
      basculeEnCours: enCours ? toBasculeSaisonDto(enCours) : null,
      basculePossible: precondition.possible,
      basculeImpossibleRaison: precondition.possible
        ? null
        : precondition.raison,
      compteurs,
    };
  }
}
