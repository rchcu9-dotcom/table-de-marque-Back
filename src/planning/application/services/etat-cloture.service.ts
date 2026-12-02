import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PlanningPrismaService } from '../../infrastructure/persistence/planning-prisma.service';
import { BasculeSaisonRepository } from '../../domain/repositories/bascule-saison.repository';
import { SaisonTaRepository } from '../../domain/repositories/saison-ta.repository';
import {
  PLANNING_CONFIRMATION_REPOSITORY,
  PlanningConfirmationRepository,
} from '../../domain/repositories/planning-confirmation.repository';
import {
  INSCRIPTION_EDITION_JOUR_REPOSITORY,
  InscriptionEditionJourRepository,
} from '../../domain/repositories/inscription-edition-jour.repository';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../domain/repositories/format-graphe.repository';
import { placesAffectablesPhase1 } from '../../domain/regles/equipes-retenues';
import { jourDe } from '../../domain/saison/plage-edition';
import {
  compterCandidatures,
  evaluerCloture,
  parametresSportifsRemplis,
  statutBasculeEdition,
} from '../../domain/cloture/evaluer-cloture';
import { GetParametresSportifsUseCase } from '../use-cases/get-parametres-sportifs.usecase';
import { EquipesSimulationService } from './equipes-simulation.service';
import { EtatClotureDto } from '../dto/cloture/etat-cloture.dto';

/**
 * Seul assembleur des entrées de la check-list de clôture (spec cloture-2,
 * architecture C2) : lecture seule, compose inscription et planning, puis
 * délègue toute décision à evaluerCloture.
 *
 * Le graphe est lu directement depuis le repository (pas via
 * GetFormatGrapheUseCase, dont la migration lazy écrit) : un GET n'écrit rien.
 */
@Injectable()
export class EtatClotureService {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly getParametresSportifs: GetParametresSportifsUseCase,
    private readonly equipesSimulation: EquipesSimulationService,
    private readonly basculeRepo: BasculeSaisonRepository,
    private readonly saisonRepo: SaisonTaRepository,
    @Inject(PLANNING_CONFIRMATION_REPOSITORY)
    private readonly confirmations: PlanningConfirmationRepository,
    @Inject(INSCRIPTION_EDITION_JOUR_REPOSITORY)
    private readonly jours: InscriptionEditionJourRepository,
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly grapheRepo: FormatGrapheRepository,
  ) {}

  async evaluer(editionId: number): Promise<EtatClotureDto> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { id: true, etape: true, affichagePlanningPublic: true },
    });
    if (!edition) {
      throw new NotFoundException(`Édition ${editionId} introuvable`);
    }

    const [
      inscriptions,
      parametres,
      grapheBrut,
      journal,
      compteurs,
      confirmation,
      joursEdition,
    ] = await Promise.all([
      this.prisma.inscInscription.findMany({
        where: { editionId },
        select: { statut: true },
      }),
      this.getParametresSportifs.execute(editionId),
      this.grapheRepo.getGraphe(editionId),
      this.basculeRepo.journal(editionId),
      this.saisonRepo.compteurs(),
      this.confirmations.derniere(editionId),
      this.jours.findByEdition(editionId),
    ]);

    const graphe = grapheBrut.phases.length > 0 ? grapheBrut : null;
    const resolution = await this.equipesSimulation.resoudre(
      editionId,
      parametres.nbPlacesMax,
      graphe,
    );

    const bascules = journal.filter((b) => b.statut !== 'ABANDONNEE');
    const statut = statutBasculeEdition(bascules);
    // Date de synchronisation : celle de la bascule la plus récente qui l'a faite.
    const synchroAt =
      bascules
        .map((b) => b.synchroAt)
        .filter((d): d is Date => d != null)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    const joursTries = joursEdition.map((j) => jourDe(j.date)).sort();

    const etat = evaluerCloture({
      etape: edition.etape,
      affichagePlanningPublic: edition.affichagePlanningPublic === true,
      candidatures: compterCandidatures(
        inscriptions.map((i) => i.statut),
        parametres.nbPlacesMax,
      ),
      parametresSportifsRemplis: parametresSportifsRemplis(parametres),
      affectationPhase1: {
        avecGraphe: graphe != null,
        places: graphe
          ? placesAffectablesPhase1(graphe).length
          : resolution.equipes.length,
        fictives: resolution.nbFictif,
      },
      bascule: { statut, synchroAt },
      site: {
        nbEquipes: compteurs.ta_equipes ?? 0,
        nbJoueurs: compteurs.ta_joueurs ?? 0,
      },
      confirmation,
      plage:
        joursTries.length > 0
          ? { du: joursTries[0], au: joursTries[joursTries.length - 1] }
          : null,
    });

    return {
      editionId: edition.id,
      etape: edition.etape,
      affichagePlanningPublic: edition.affichagePlanningPublic === true,
      ...etat,
    };
  }
}
