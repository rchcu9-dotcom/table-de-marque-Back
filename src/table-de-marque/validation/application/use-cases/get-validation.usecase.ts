import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '@/table-de-marque/domain/repositories/match-live.repository';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { ReglesMatchService } from '@/table-de-marque/application/services/regles-match.service';
import {
  Blocage,
  ControleJournalService,
} from '@/table-de-marque/application/services/controle-journal.service';
import { ValidationResultat } from '@/table-de-marque/domain/entities/match-live.entity';
import {
  PLANNING_MATCH_WRITER,
  PlanningMatchWriter,
} from '@/planning/domain/repositories/planning-match-writer.repository';
import { DependancesResultatService } from '../services/dependances-resultat.service';
import { ResultatTransactionRepository } from '../../infrastructure/resultat-transaction.repository';
import { AuditVue } from '../../domain/resultat-match';

export type ValidationInfo = {
  numMatch: number;
  etat: string;
  validation: ValidationResultat | null;
  /** Tirs au but exigés en cas d'égalité. */
  aElimination: boolean;
  /** Tirs au but à saisir pour valider (à élimination ET à égalité). */
  tabRequis: boolean;
  equipes: {
    equipeId1: number | null;
    equipe1Nom: string;
    equipeId2: number | null;
    equipe2Nom: string;
  } | null;
  /** Contrôles bloquants du journal (calculés en TERMINE seulement). */
  blocages: Blocage[];
  /** 5 dernières entrées d'audit, les plus récentes d'abord. */
  audit: AuditVue[];
};

/** État de validation d'un match, pour l'écran de la table de marque (route opérateur). */
@Injectable()
export class GetValidationUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(PLANNING_MATCH_WRITER)
    private readonly matchWriter: PlanningMatchWriter,
    private readonly reglesService: ReglesMatchService,
    private readonly controleJournal: ControleJournalService,
    private readonly dependances: DependancesResultatService,
    private readonly transaction: ResultatTransactionRepository,
  ) {}

  async execute(numMatch: number): Promise<ValidationInfo> {
    const live = await this.matchLiveRepo.findByNumMatch(numMatch);
    if (!live) {
      throw new NotFoundException(
        `MatchLive introuvable pour le match ${numMatch}`,
      );
    }
    const [aElimination, equipes, audit, blocages] = await Promise.all([
      this.dependances.estAElimination(numMatch),
      this.matchWriter.trouverEquipesMatch(numMatch),
      this.transaction.audit(numMatch),
      live.etat === MatchLiveEtat.TERMINE
        ? this.reglesService
            .getRegles(numMatch)
            .then((r) => this.controleJournal.controlerJournal(numMatch, r))
        : Promise.resolve([] as Blocage[]),
    ]);
    return {
      numMatch,
      etat: live.etat,
      validation: live.validation,
      aElimination,
      tabRequis: aElimination && live.score1Cache === live.score2Cache,
      equipes,
      blocages,
      audit,
    };
  }
}
