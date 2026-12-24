import { Module } from '@nestjs/common';
import { InscriptionModule } from '@/inscription/inscription.module';
import { PersistenceModule } from '@/infrastructure/persistence/persistence.module';
import { EvenementsModule } from '@/evenements/evenements.module';
import { TableDeMarqueModule } from '@/table-de-marque/infrastructure/http/table-de-marque.module';
import { PlanningModule } from '@/planning/infrastructure/http/planning.module';
import { TableDeMarqueValidationController } from './infrastructure/table-de-marque-validation.controller';
import { ResultatTransactionRepository } from './infrastructure/resultat-transaction.repository';
import { DependancesResultatService } from './application/services/dependances-resultat.service';
import { ImpactResultatService } from './application/services/impact-resultat.service';
import { GetValidationUseCase } from './application/use-cases/get-validation.usecase';
import { ValiderResultatUseCase } from './application/use-cases/valider-resultat.usecase';
import { RouvrirResultatUseCase } from './application/use-cases/rouvrir-resultat.usecase';

/**
 * Validation du résultat, impact et réouverture (ADR-007). Module distinct car
 * PlanningModule importe déjà TableDeMarqueModule : celui-ci importe les deux, sans cycle.
 */
@Module({
  imports: [
    InscriptionModule,
    PersistenceModule,
    TableDeMarqueModule,
    PlanningModule,
    EvenementsModule,
  ],
  controllers: [TableDeMarqueValidationController],
  providers: [
    ResultatTransactionRepository,
    DependancesResultatService,
    ImpactResultatService,
    GetValidationUseCase,
    ValiderResultatUseCase,
    RouvrirResultatUseCase,
  ],
})
export class TableDeMarqueValidationModule {}
