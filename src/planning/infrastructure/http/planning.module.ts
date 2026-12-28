import { Module } from '@nestjs/common';
import { InscriptionModule } from '@/inscription/inscription.module';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module';
import { NotificationsModule } from '@/notifications/notifications.module';
import { TableDeMarqueModule } from '@/table-de-marque/infrastructure/http/table-de-marque.module';
import { ParametresSportifsController } from './parametres-sportifs.controller';
import { PlanningController } from './planning.controller';
import { PlaceholdersController } from './placeholders.controller';
import { FormatGrapheController } from './format-graphe.controller';
import { PlanningPrismaService } from '../persistence/planning-prisma.service';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { PrismaInscriptionEditionJourRepository } from '../persistence/prisma-inscription-edition-jour.repository';
import { PrismaActiviteCatalogueRepository } from '../persistence/prisma-activite-catalogue.repository';
import { PrismaCreneauActiviteRepository } from '../persistence/prisma-creneau-activite.repository';
import { PrismaPlanningConfirmationRepository } from '../persistence/prisma-planning-confirmation.repository';
import { PrismaPlanningMatchWriter } from '../persistence/prisma-planning-match-writer.repository';
import { PrismaPlanningMatchSlotRepository } from '../persistence/prisma-planning-match-slot.repository';
import { PrismaFormatGrapheRepository } from '../persistence/prisma-format-graphe.repository';
import { INSCRIPTION_EDITION_JOUR_REPOSITORY } from '../../domain/repositories/inscription-edition-jour.repository';
import { ACTIVITE_CATALOGUE_REPOSITORY } from '../../domain/repositories/activite-catalogue.repository';
import { CRENEAU_ACTIVITE_REPOSITORY } from '../../domain/repositories/creneau-activite.repository';
import { PLANNING_CONFIRMATION_REPOSITORY } from '../../domain/repositories/planning-confirmation.repository';
import { PLANNING_MATCH_WRITER } from '../../domain/repositories/planning-match-writer.repository';
import { PLANNING_MATCH_SLOT_REPOSITORY } from '../../domain/repositories/planning-match-slot.repository';
import { FORMAT_GRAPHE_REPOSITORY } from '../../domain/repositories/format-graphe.repository';
import { EquipesSimulationService } from '../../application/services/equipes-simulation.service';
import { GenerationMatchsService } from '../../application/services/generation-matchs.service';
import { GenerationMatchsGrapheService } from '../../application/services/generation-matchs-graphe.service';
import { FormatGrapheValidationService } from '../../application/services/format-graphe-validation.service';
import { FormatPresetGeneratorService } from '../../application/services/format-preset-generator.service';
import { PlacementActivitesService } from '../../application/services/placement-activites.service';
import { VerificationPlanningService } from '../../application/services/verification-planning.service';
import { PlanningSimulationCacheService } from '../../application/services/planning-simulation-cache.service';
import { PlanningPlaceholderResolverService } from '../../application/services/planning-placeholder-resolver.service';
import { PlanningPlaceholderResolverListener } from '../../application/listeners/planning-placeholder-resolver.listener';
import { GetParametresSportifsUseCase } from '../../application/use-cases/get-parametres-sportifs.usecase';
import { UpdateParametresSportifsUseCase } from '../../application/use-cases/update-parametres-sportifs.usecase';
import { ListJoursUseCase } from '../../application/use-cases/list-jours.usecase';
import { UpsertJourUseCase } from '../../application/use-cases/upsert-jour.usecase';
import { DeleteJourUseCase } from '../../application/use-cases/delete-jour.usecase';
import { GetActivitesCatalogueUseCase } from '../../application/use-cases/activite-catalogue/get-activites-catalogue.usecase';
import { CreerActiviteCatalogueUseCase } from '../../application/use-cases/activite-catalogue/creer-activite-catalogue.usecase';
import { ModifierActiviteCatalogueUseCase } from '../../application/use-cases/activite-catalogue/modifier-activite-catalogue.usecase';
import { SupprimerActiviteCatalogueUseCase } from '../../application/use-cases/activite-catalogue/supprimer-activite-catalogue.usecase';
import { GetCreneauxActiviteUseCase } from '../../application/use-cases/creneau-activite/get-creneaux-activite.usecase';
import { CreerCreneauActiviteUseCase } from '../../application/use-cases/creneau-activite/creer-creneau-activite.usecase';
import { ModifierCreneauActiviteUseCase } from '../../application/use-cases/creneau-activite/modifier-creneau-activite.usecase';
import { SupprimerCreneauActiviteUseCase } from '../../application/use-cases/creneau-activite/supprimer-creneau-activite.usecase';
import { GenererGrilleCreneauxUseCase } from '../../application/use-cases/creneau-activite/generer-grille-creneaux.usecase';
import { SimulerPlanningUseCase } from '../../application/use-cases/simuler-planning.usecase';
import { ExporterSimulationUseCase } from '../../application/use-cases/exporter-simulation.usecase';
import { ImporterSimulationUseCase } from '../../application/use-cases/importer-simulation.usecase';
import { AjusterSimulationUseCase } from '../../application/use-cases/ajuster-simulation.usecase';
import { AjusterActiviteSimulationUseCase } from '../../application/use-cases/ajuster-activite-simulation.usecase';
import { AnnulerAjustementSimulationUseCase } from '../../application/use-cases/annuler-ajustement-simulation.usecase';
import { ReverificationAjustementService } from '../../application/services/reverification-ajustement.service';
import { SuggestionsCorrectionService } from '../../application/services/suggestions-correction.service';
import { GetSuggestionsCorrectionUseCase } from '../../application/use-cases/get-suggestions-correction.usecase';
import { ReplacerActivitesEquipeUseCase } from '../../application/use-cases/replacer-activites-equipe.usecase';
import { ConfirmerPlanningUseCase } from '../../application/use-cases/confirmer-planning.usecase';
import { GetVerificationPlanningUseCase } from '../../application/use-cases/get-verification-planning.usecase';
import { GetPlaceholdersUseCase } from '../../application/use-cases/get-placeholders.usecase';
import { RevaliderPlaceholdersUseCase } from '../../application/use-cases/revalider-placeholders.usecase';
import { ResoudrePlaceholderManuelUseCase } from '../../application/use-cases/resoudre-placeholder-manuel.usecase';
import { GetFormatGrapheUseCase } from '../../application/use-cases/format-graphe/get-format-graphe.usecase';
import { CreerPhaseUseCase } from '../../application/use-cases/format-graphe/creer-phase.usecase';
import { ModifierPhaseUseCase } from '../../application/use-cases/format-graphe/modifier-phase.usecase';
import { SupprimerPhaseUseCase } from '../../application/use-cases/format-graphe/supprimer-phase.usecase';
import { ReordonnerPhasesUseCase } from '../../application/use-cases/format-graphe/reordonner-phases.usecase';
import { CreerGroupeUseCase } from '../../application/use-cases/format-graphe/creer-groupe.usecase';
import { ModifierGroupeUseCase } from '../../application/use-cases/format-graphe/modifier-groupe.usecase';
import { SupprimerGroupeUseCase } from '../../application/use-cases/format-graphe/supprimer-groupe.usecase';
import { AjouterPlaceAliasUseCase } from '../../application/use-cases/format-graphe/ajouter-place-alias.usecase';
import { SupprimerPlaceUseCase } from '../../application/use-cases/format-graphe/supprimer-place.usecase';
import { DefinirLienUseCase } from '../../application/use-cases/format-graphe/definir-lien.usecase';
import { MarquerEliminieUseCase } from '../../application/use-cases/format-graphe/marquer-elimine.usecase';
import { ReinitialiserLienUseCase } from '../../application/use-cases/format-graphe/reinitialiser-lien.usecase';
import { AssocierPhaseJourUseCase } from '../../application/use-cases/format-graphe/associer-phase-jour.usecase';
import { DissocierPhaseJourUseCase } from '../../application/use-cases/format-graphe/dissocier-phase-jour.usecase';
import { ModifierToursPhaseJourUseCase } from '../../application/use-cases/format-graphe/modifier-tours-phase-jour.usecase';
import { GenererPresetUseCase } from '../../application/use-cases/format-graphe/generer-preset.usecase';
import { GetEquipesCandidatesUseCase } from '../../application/use-cases/affectation/get-equipes-candidates.usecase';
import { AffecterEquipePlaceUseCase } from '../../application/use-cases/affectation/affecter-equipe-place.usecase';
import { EnregistrerAffectationsUseCase } from '../../application/use-cases/affectation/enregistrer-affectations.usecase';
import { ProposerAffectationsUseCase } from '../../application/use-cases/affectation/proposer-affectations.usecase';
import { AffectationValidationService } from '../../application/services/affectation-validation.service';
import { CacheModule } from '@/infrastructure/cache/cache.module';
import { SaisonTaController } from './saison-ta.controller';
import { PrismaSaisonTaRepository } from '../persistence/prisma-saison-ta.repository';
import { PrismaBasculeSaisonRepository } from '../persistence/prisma-bascule-saison.repository';
import { TaCacheInvalidatorAdapter } from '../cache/ta-cache-invalidator.adapter';
import { SaisonTaRepository } from '../../domain/repositories/saison-ta.repository';
import { BasculeSaisonRepository } from '../../domain/repositories/bascule-saison.repository';
import { TaCacheInvalidator } from '../../domain/repositories/ta-cache-invalidator';
import { SaisonTaGuardService } from '../../application/services/saison-ta-guard.service';
import { ResoudreSlotsEquipesService } from '../../application/services/resoudre-slots-equipes.service';
import { GetEtatSaisonUseCase } from '../../application/use-cases/saison/get-etat-saison.usecase';
import { DemarrerBasculeUseCase } from '../../application/use-cases/saison/demarrer-bascule.usecase';
import { TelechargerDumpBasculeUseCase } from '../../application/use-cases/saison/telecharger-dump-bascule.usecase';
import { PurgerSaisonUseCase } from '../../application/use-cases/saison/purger-saison.usecase';
import { SynchroniserEquipesUseCase } from '../../application/use-cases/saison/synchroniser-equipes.usecase';
import { AbandonnerBasculeUseCase } from '../../application/use-cases/saison/abandonner-bascule.usecase';
import { GetJournalBasculesUseCase } from '../../application/use-cases/saison/get-journal-bascules.usecase';
import { SynchroniserRostersService } from '../../application/services/synchroniser-rosters.service';
import { ClotureController } from './cloture.controller';
import { EtatClotureService } from '../../application/services/etat-cloture.service';
import { PublierPlanningUseCase } from '../../application/use-cases/cloture/publier-planning.usecase';
import { DepublierPlanningUseCase } from '../../application/use-cases/cloture/depublier-planning.usecase';
import { LancerTournoiUseCase } from '../../application/use-cases/cloture/lancer-tournoi.usecase';
import { TournoiPublicController } from './tournoi-public.controller';
import { GetStructureTournoiUseCase } from '../../application/use-cases/tournoi-public/get-structure-tournoi.usecase';
import { GetCreneauxActivitePublicsUseCase } from '../../application/use-cases/tournoi-public/get-creneaux-activite-publics.usecase';
import { GetClassementsGroupesUseCase } from '../../application/use-cases/tournoi-public/get-classements-groupes.usecase';
import { TOURNOI_PUBLIC_READER } from '../../domain/repositories/tournoi-public.reader';
import { PrismaTournoiPublicReader } from '../persistence/prisma-tournoi-public.reader';

@Module({
  imports: [
    PrismaModule,
    InscriptionModule,
    PersistenceModule,
    TableDeMarqueModule,
    // Invalidation du cache public après la bascule de saison (B10).
    CacheModule,
    NotificationsModule,
  ],
  controllers: [
    ParametresSportifsController,
    PlanningController,
    PlaceholdersController,
    FormatGrapheController,
    SaisonTaController,
    // Check-list de clôture, publication du planning, lancement (spec cloture-2).
    ClotureController,
    // Structure publique du tournoi et créneaux d'activité publics (spec planning challenges/repas).
    TournoiPublicController,
  ],
  providers: [
    { provide: PlanningPrismaService, useExisting: PrismaService },
    {
      provide: INSCRIPTION_EDITION_JOUR_REPOSITORY,
      useClass: PrismaInscriptionEditionJourRepository,
    },
    {
      provide: ACTIVITE_CATALOGUE_REPOSITORY,
      useClass: PrismaActiviteCatalogueRepository,
    },
    {
      provide: CRENEAU_ACTIVITE_REPOSITORY,
      useClass: PrismaCreneauActiviteRepository,
    },
    {
      provide: PLANNING_CONFIRMATION_REPOSITORY,
      useClass: PrismaPlanningConfirmationRepository,
    },
    { provide: PLANNING_MATCH_WRITER, useClass: PrismaPlanningMatchWriter },
    {
      provide: PLANNING_MATCH_SLOT_REPOSITORY,
      useClass: PrismaPlanningMatchSlotRepository,
    },
    {
      provide: FORMAT_GRAPHE_REPOSITORY,
      useClass: PrismaFormatGrapheRepository,
    },
    EquipesSimulationService,
    GenerationMatchsService,
    GenerationMatchsGrapheService,
    FormatGrapheValidationService,
    FormatPresetGeneratorService,
    PlacementActivitesService,
    VerificationPlanningService,
    PlanningSimulationCacheService,
    ReverificationAjustementService,
    SuggestionsCorrectionService,
    PlanningPlaceholderResolverService,
    PlanningPlaceholderResolverListener,
    GetParametresSportifsUseCase,
    UpdateParametresSportifsUseCase,
    ListJoursUseCase,
    UpsertJourUseCase,
    DeleteJourUseCase,
    GetActivitesCatalogueUseCase,
    CreerActiviteCatalogueUseCase,
    ModifierActiviteCatalogueUseCase,
    SupprimerActiviteCatalogueUseCase,
    GetCreneauxActiviteUseCase,
    CreerCreneauActiviteUseCase,
    ModifierCreneauActiviteUseCase,
    SupprimerCreneauActiviteUseCase,
    GenererGrilleCreneauxUseCase,
    SimulerPlanningUseCase,
    ExporterSimulationUseCase,
    ImporterSimulationUseCase,
    AjusterSimulationUseCase,
    AjusterActiviteSimulationUseCase,
    AnnulerAjustementSimulationUseCase,
    GetSuggestionsCorrectionUseCase,
    ReplacerActivitesEquipeUseCase,
    ConfirmerPlanningUseCase,
    GetVerificationPlanningUseCase,
    GetPlaceholdersUseCase,
    RevaliderPlaceholdersUseCase,
    ResoudrePlaceholderManuelUseCase,
    GetFormatGrapheUseCase,
    CreerPhaseUseCase,
    ModifierPhaseUseCase,
    SupprimerPhaseUseCase,
    ReordonnerPhasesUseCase,
    CreerGroupeUseCase,
    ModifierGroupeUseCase,
    SupprimerGroupeUseCase,
    AjouterPlaceAliasUseCase,
    SupprimerPlaceUseCase,
    DefinirLienUseCase,
    MarquerEliminieUseCase,
    ReinitialiserLienUseCase,
    AssocierPhaseJourUseCase,
    DissocierPhaseJourUseCase,
    ModifierToursPhaseJourUseCase,
    GenererPresetUseCase,
    GetEquipesCandidatesUseCase,
    AffecterEquipePlaceUseCase,
    EnregistrerAffectationsUseCase,
    ProposerAffectationsUseCase,
    AffectationValidationService,
    // Garde-fou et bascule de saison des TA_* (planning-confirmation-garde-fou-changement-saison).
    { provide: SaisonTaRepository, useClass: PrismaSaisonTaRepository },
    {
      provide: BasculeSaisonRepository,
      useClass: PrismaBasculeSaisonRepository,
    },
    { provide: TaCacheInvalidator, useClass: TaCacheInvalidatorAdapter },
    SaisonTaGuardService,
    ResoudreSlotsEquipesService,
    GetEtatSaisonUseCase,
    DemarrerBasculeUseCase,
    TelechargerDumpBasculeUseCase,
    PurgerSaisonUseCase,
    SynchroniserEquipesUseCase,
    AbandonnerBasculeUseCase,
    GetJournalBasculesUseCase,
    SynchroniserRostersService,
    EtatClotureService,
    PublierPlanningUseCase,
    DepublierPlanningUseCase,
    LancerTournoiUseCase,
    { provide: TOURNOI_PUBLIC_READER, useClass: PrismaTournoiPublicReader },
    GetStructureTournoiUseCase,
    GetCreneauxActivitePublicsUseCase,
    GetClassementsGroupesUseCase,
  ],
  // Exportés pour TableDeMarqueValidationModule (validation / réouverture d'un résultat,
  // spec tdm-validation-resultat-et-impact, ADR-007) : résolution et dé-résolution des places.
  // SynchroniserRostersService : publication / lancement (spec cloture-1, J10).
  exports: [
    PlanningPrismaService,
    PlanningPlaceholderResolverService,
    PLANNING_MATCH_SLOT_REPOSITORY,
    PLANNING_MATCH_WRITER,
    SynchroniserRostersService,
    // Saisie du challenge (feature 1) : ordre du fil des équipes.
    GetCreneauxActivitePublicsUseCase,
  ],
})
export class PlanningModule {}
