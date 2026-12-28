import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import {
  PlanningMatchWriter,
  PLANNING_MATCH_WRITER,
} from '../../domain/repositories/planning-match-writer.repository';
import {
  CreneauActiviteRepository,
  CRENEAU_ACTIVITE_REPOSITORY,
} from '../../domain/repositories/creneau-activite.repository';
import {
  PlanningConfirmationRepository,
  PLANNING_CONFIRMATION_REPOSITORY,
} from '../../domain/repositories/planning-confirmation.repository';
import { ConfirmerPlanningDto } from '../dto/confirmer-planning.dto';
import { SaisonTaGuardService } from '../services/saison-ta-guard.service';
import { BasculeSaisonRepository } from '../../domain/repositories/bascule-saison.repository';
import { PlanningPrismaService } from '../../infrastructure/persistence/planning-prisma.service';
import { MESSAGE_PLANNING_PUBLIE } from '@/inscription/domain/edition-regles';
import { conflitCloture } from '../services/conflit-cloture';
import { NettoyagePushService } from '@/notifications/application/services/nettoyage-push.service';

export type ConfirmerPlanningResult = {
  nbMatchsCrees: number;
  nbActivitesCrees: number;
  /** Lignes SURFACAGE écrites dans TA_MATCHS (spec planning-ordonnancement-patinoire-et-surfacage O11). */
  nbSurfacagesCrees: number;
};

@Injectable()
export class ConfirmerPlanningUseCase {
  private readonly logger = new Logger(ConfirmerPlanningUseCase.name);

  constructor(
    private readonly cache: PlanningSimulationCacheService,
    @Inject(PLANNING_MATCH_WRITER)
    private readonly matchWriter: PlanningMatchWriter,
    @Inject(CRENEAU_ACTIVITE_REPOSITORY)
    private readonly creneauActiviteRepository: CreneauActiviteRepository,
    @Inject(PLANNING_CONFIRMATION_REPOSITORY)
    private readonly confirmationRepository: PlanningConfirmationRepository,
    // @Optional() pour les specs existantes uniquement : PlanningModule les fournit toujours.
    @Optional() private readonly saisonGuard?: SaisonTaGuardService,
    @Optional() private readonly basculeRepo?: BasculeSaisonRepository,
    @Optional() private readonly prisma?: PlanningPrismaService,
    @Optional() private readonly notifications?: NettoyagePushService,
  ) {}

  async execute(
    editionId: number,
    dto: ConfirmerPlanningDto,
  ): Promise<ConfirmerPlanningResult> {
    // G4 (spec cloture-2, C9) : un planning publié n'est plus reconfirmé
    // tant qu'il n'est pas dépublié. Après le lancement : comportement inchangé.
    await this.assertPlanningNonPublie(editionId);

    // Garde-fou de saison (B3) en tête, avant même la simulation : jamais
    // contourné par forcerEquipesFictives.
    await this.saisonGuard?.assertConfirmationAutorisee(editionId);

    const simulation = this.cache.get(editionId);
    if (!simulation) {
      throw new NotFoundException(
        'Aucune simulation en cours pour cette édition — relancer POST /simuler avant de confirmer',
      );
    }

    const forcer = dto.forcerEquipesFictives ?? false;
    const nbFictives = simulation.equipes.filter((e) => e.fictive).length;
    if (nbFictives > 0 && !forcer) {
      throw new BadRequestException(
        `${nbFictives} équipe(s) fictive(s) présente(s) — confirmation bloquée sauf forcerEquipesFictives=true`,
      );
    }

    const equipeIdByRef = new Map(
      simulation.equipes
        .filter((e) => e.equipeId != null)
        .map((e) => [e.ref, e.equipeId as number]),
    );

    const surfacages = simulation.surfacages ?? [];
    const nbMatchsCrees = await this.matchWriter.ecrireMatchs(
      simulation.matches,
      equipeIdByRef,
      editionId,
      surfacages,
    );
    await this.notifications?.oublierAppelsVestiaire(editionId);
    const assignations = simulation.activites.map((a) => {
      const equipeId = equipeIdByRef.get(a.equipeRef) ?? null;
      return {
        creneauId: a.creneauId,
        equipeId,
        equipeLabel: equipeId == null ? a.equipeNom : null,
        // Heure ajustée depuis l'écran comprise (spec planning-violations-4, J4).
        heureDebut: a.debut,
      };
    });
    const creneauxConfirmes =
      await this.creneauActiviteRepository.assignerEquipes(
        editionId,
        assignations,
      );

    const confirmation = await this.confirmationRepository.record({
      editionId,
      nbMatchsCrees,
      nbActivitesCrees: creneauxConfirmes.length,
      forcageEquipesFictives: forcer && nbFictives > 0,
    });

    this.cache.clear(editionId);
    await this.terminerBascule(
      editionId,
      nbMatchsCrees,
      (confirmation as { id: number } | undefined)?.id ?? null,
    );

    return {
      nbMatchsCrees,
      nbActivitesCrees: creneauxConfirmes.length,
      nbSurfacagesCrees: surfacages.length,
    };
  }

  private async assertPlanningNonPublie(editionId: number): Promise<void> {
    if (!this.prisma) return;
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { etape: true, affichagePlanningPublic: true },
    });
    if (
      edition?.etape === 'CLOTUREE' &&
      edition.affichagePlanningPublic === true
    ) {
      throw conflitCloture('PLANNING_PUBLIE', MESSAGE_PLANNING_PUBLIE, {
        editionId,
      });
    }
  }

  /** B11 : la première confirmation après la synchronisation termine la bascule de l'édition. */
  private async terminerBascule(
    editionId: number,
    nbMatchsCrees: number,
    confirmationId: number | null,
  ): Promise<void> {
    if (!this.basculeRepo) return;
    const enCours = await this.basculeRepo.enCours();
    if (
      !enCours ||
      enCours.editionId !== editionId ||
      enCours.statut !== 'EQUIPES_SYNCHRONISEES'
    )
      return;
    const terminee = await this.basculeRepo.avancer(
      enCours.id,
      ['EQUIPES_SYNCHRONISEES'],
      'TERMINEE',
      { nbMatchsCrees, confirmationId },
    );
    if (!terminee) {
      // Les matchs sont écrits : un échec du journal ne doit pas faire échouer la confirmation.
      this.logger.warn(
        `Bascule ${enCours.id} non marquée TERMINEE (statut modifié entre-temps)`,
      );
    }
  }
}
