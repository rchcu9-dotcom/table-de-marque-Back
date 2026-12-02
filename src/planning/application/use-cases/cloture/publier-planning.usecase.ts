import { Injectable, NotFoundException } from '@nestjs/common';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { TaCacheInvalidator } from '../../../domain/repositories/ta-cache-invalidator';
import { EtatClotureService } from '../../services/etat-cloture.service';
import { SynchroniserRostersService } from '../../services/synchroniser-rosters.service';
import { conflitCloture } from '../../services/conflit-cloture';
import { EtatClotureDto } from '../../dto/cloture/etat-cloture.dto';
import { Auteur } from '../saison/demarrer-bascule.usecase';

const MESSAGE_PUBLICATION_IMPOSSIBLE =
  "Publication impossible : la check-list « Inscriptions clôturées » n'est pas terminée.";

/**
 * POST /inscription/editions/:id/publier-planning (spec cloture-2 §4, C4).
 * Idempotent si déjà publié ; sinon vérifie la check-list, resynchronise les
 * joueurs, puis pose le drapeau de façon conditionnelle et invalide les caches
 * publics. Un échec de synchronisation laisse l'édition non publiée.
 */
@Injectable()
export class PublierPlanningUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly etatCloture: EtatClotureService,
    private readonly rosters: SynchroniserRostersService,
    private readonly caches: TaCacheInvalidator,
  ) {}

  async execute(editionId: number, auteur: Auteur): Promise<EtatClotureDto> {
    const edition = await this.lire(editionId);
    if (edition.affichagePlanningPublic && edition.etape === 'CLOTUREE') {
      return this.etatCloture.evaluer(editionId);
    }

    const etat = await this.etatCloture.evaluer(editionId);
    if (!etat.publiable) {
      throw conflitCloture(
        'PUBLICATION_IMPOSSIBLE',
        MESSAGE_PUBLICATION_IMPOSSIBLE,
        { manquantes: etat.manquantes, etape: etat.etape },
      );
    }

    await this.rosters.synchroniser(editionId, auteur);

    const { count } = await this.prisma.inscEdition.updateMany({
      where: {
        id: editionId,
        etape: 'CLOTUREE',
        affichagePlanningPublic: false,
      },
      data: { affichagePlanningPublic: true },
    });
    if (count === 0) {
      // Course : déjà publié par un autre organisateur (OK), ou étape changée (409).
      const relue = await this.lire(editionId);
      if (!(relue.affichagePlanningPublic && relue.etape === 'CLOTUREE')) {
        throw conflitCloture(
          'PUBLICATION_IMPOSSIBLE',
          MESSAGE_PUBLICATION_IMPOSSIBLE,
          { manquantes: [], etape: relue.etape },
        );
      }
    }

    await this.caches.invaliderTout();
    return this.etatCloture.evaluer(editionId);
  }

  private async lire(editionId: number) {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { etape: true, affichagePlanningPublic: true },
    });
    if (!edition) {
      throw new NotFoundException(`Édition ${editionId} introuvable`);
    }
    return {
      etape: edition.etape,
      affichagePlanningPublic: edition.affichagePlanningPublic === true,
    };
  }
}
