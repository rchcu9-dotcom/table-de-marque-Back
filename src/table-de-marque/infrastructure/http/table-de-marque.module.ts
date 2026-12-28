import { Module } from '@nestjs/common';
import { InscriptionModule } from '@/inscription/inscription.module';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module';
import { TableDeMarqueController } from './table-de-marque.controller';
import { TableDeMarquePrismaService } from '../persistence/table-de-marque-prisma.service';
import { PrismaModule } from '@/infrastructure/persistence/mysql/prisma.module';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { EvenementsModule } from '@/evenements/evenements.module';
import { NotificationsModule } from '@/notifications/notifications.module';
import { PrismaTransactionMatch } from '../persistence/prisma-transaction-match';
import { TRANSACTION_MATCH } from '../../domain/repositories/transaction-match';
import { PrismaMatchLiveRepository } from '../persistence/prisma-match-live.repository';
import { PrismaMatchButRepository } from '../persistence/prisma-match-but.repository';
import { PrismaMatchPenaliteRepository } from '../persistence/prisma-match-penalite.repository';
import { PrismaMatchTypePenaliteRepository } from '../persistence/prisma-match-type-penalite.repository';
import { MATCH_LIVE_REPOSITORY } from '../../domain/repositories/match-live.repository';
import { MATCH_BUT_REPOSITORY } from '../../domain/repositories/match-but.repository';
import { MATCH_PENALITE_REPOSITORY } from '../../domain/repositories/match-penalite.repository';
import { MATCH_TYPE_PENALITE_REPOSITORY } from '../../domain/repositories/match-type-penalite.repository';
import { MatchLiveEtatService } from '../../application/services/match-live-etat.service';
import { AnnoncerMatchUseCase } from '../../application/use-cases/annoncer-match.usecase';
import { DemarrerMatchUseCase } from '../../application/use-cases/demarrer-match.usecase';
import { PauserMatchUseCase } from '../../application/use-cases/pauser-match.usecase';
import { TerminerMatchUseCase } from '../../application/use-cases/terminer-match.usecase';
import { EditerChronoUseCase } from '../../application/use-cases/editer-chrono.usecase';
import { AjouterButUseCase } from '../../application/use-cases/ajouter-but.usecase';
import { SupprimerButUseCase } from '../../application/use-cases/supprimer-but.usecase';
import { AjouterPenaliteUseCase } from '../../application/use-cases/ajouter-penalite.usecase';
import { SupprimerPenaliteUseCase } from '../../application/use-cases/supprimer-penalite.usecase';
import { GetEffectifsMatchUseCase } from '../../application/use-cases/get-effectifs-match.usecase';
import { GetMatchLiveUseCase } from '../../application/use-cases/get-match-live.usecase';
import { TableDeMarquePreparationController } from './table-de-marque-preparation.controller';
import { PrismaMatchPreparationRepository } from '../persistence/prisma-match-preparation.repository';
import { MATCH_PREPARATION_REPOSITORY } from '../../domain/repositories/match-preparation.repository';
import { GetMatchPreparationUseCase } from '../../application/use-cases/get-match-preparation.usecase';
import { MettreAJourPreparationUseCase } from '../../application/use-cases/mettre-a-jour-preparation.usecase';
import { TableDeMarqueAgendaController } from './table-de-marque-agenda.controller';
import { PrismaAgendaGlaceRepository } from '../persistence/prisma-agenda-glace.repository';
import { AGENDA_GLACE_REPOSITORY } from '../../domain/repositories/agenda-glace.repository';
import { GetAgendaGlaceUseCase } from '../../application/use-cases/get-agenda-glace.usecase';
import { ModifierButUseCase } from '../../application/use-cases/modifier-but.usecase';
import { ModifierPenaliteUseCase } from '../../application/use-cases/modifier-penalite.usecase';
import { GetReglesMatchUseCase } from '../../application/use-cases/get-regles-match.usecase';
import { ReglesMatchService } from '../../application/services/regles-match.service';
import { ControleSaisieService } from '../../application/services/controle-saisie.service';
import { ControleJournalService } from '../../application/services/controle-journal.service';

@Module({
  imports: [
    PrismaModule,
    InscriptionModule,
    PersistenceModule,
    EvenementsModule,
    NotificationsModule,
  ],
  controllers: [
    TableDeMarqueController,
    TableDeMarquePreparationController,
    TableDeMarqueAgendaController,
  ],
  providers: [
    { provide: TableDeMarquePrismaService, useExisting: PrismaService },
    { provide: MATCH_LIVE_REPOSITORY, useClass: PrismaMatchLiveRepository },
    { provide: MATCH_BUT_REPOSITORY, useClass: PrismaMatchButRepository },
    {
      provide: MATCH_PENALITE_REPOSITORY,
      useClass: PrismaMatchPenaliteRepository,
    },
    {
      provide: MATCH_TYPE_PENALITE_REPOSITORY,
      useClass: PrismaMatchTypePenaliteRepository,
    },
    {
      provide: MATCH_PREPARATION_REPOSITORY,
      useClass: PrismaMatchPreparationRepository,
    },
    { provide: TRANSACTION_MATCH, useClass: PrismaTransactionMatch },
    { provide: AGENDA_GLACE_REPOSITORY, useClass: PrismaAgendaGlaceRepository },
    MatchLiveEtatService,
    AnnoncerMatchUseCase,
    DemarrerMatchUseCase,
    PauserMatchUseCase,
    TerminerMatchUseCase,
    EditerChronoUseCase,
    AjouterButUseCase,
    SupprimerButUseCase,
    AjouterPenaliteUseCase,
    SupprimerPenaliteUseCase,
    GetEffectifsMatchUseCase,
    GetMatchLiveUseCase,
    GetMatchPreparationUseCase,
    MettreAJourPreparationUseCase,
    GetAgendaGlaceUseCase,
    ReglesMatchService,
    ControleSaisieService,
    ModifierButUseCase,
    ModifierPenaliteUseCase,
    GetReglesMatchUseCase,
    ControleJournalService,
  ],
  // MATCH_LIVE_REPOSITORY exporté pour le module planning (résolution
  // automatique des placeholders de bracket à partir des résultats live —
  // spec "lors-du-déroulement-live..."). Le reste sert au module de validation
  // du résultat (tdm-validation-resultat-et-impact, ADR-007).
  exports: [
    MATCH_LIVE_REPOSITORY,
    AGENDA_GLACE_REPOSITORY,
    ReglesMatchService,
    ControleJournalService,
  ],
})
export class TableDeMarqueModule {}
