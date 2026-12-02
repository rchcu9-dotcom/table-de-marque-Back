import { Inject, Injectable } from '@nestjs/common';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_PENALITE_REPOSITORY,
  MatchPenaliteRepository,
} from '../../domain/repositories/match-penalite.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { AjouterPenaliteDto } from '../dto/ajouter-penalite.dto';
import { chargerMatchSaisissable } from '../services/match-saisissable';
import {
  ReglesMatch,
  ReglesMatchService,
} from '../services/regles-match.service';
import {
  ControleSaisieService,
  SaisiePenalite,
} from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';

/**
 * Durée effective : celle saisie, sinon la durée par défaut du type pour l'édition
 * (critère 2 : mineure U11 = 60 s). Type inconnu : 0, refusé ensuite par le contrôle.
 */
export function saisiePenaliteAvecDuree(
  dto: AjouterPenaliteDto,
  regles: ReglesMatch,
): SaisiePenalite {
  const defaut = regles.typesPenalite.find(
    (t) => t.code === dto.typePenaliteCode,
  )?.dureeSecondesDefaut;
  return {
    equipeId: dto.equipeId,
    joueurId: dto.joueurId,
    typePenaliteCode: dto.typePenaliteCode,
    dureeSecondes: dto.dureeSecondes ?? defaut ?? 0,
    tempsJeuDebut: dto.tempsJeuDebut,
  };
}

@Injectable()
export class AjouterPenaliteUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_PENALITE_REPOSITORY)
    private readonly matchPenaliteRepo: MatchPenaliteRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
  ) {}

  async execute(
    numMatch: number,
    dto: AjouterPenaliteDto,
  ): Promise<MatchPenalite> {
    const existing = await chargerMatchSaisissable(
      this.matchLiveRepo,
      numMatch,
    );
    const regles = await this.reglesService.getRegles(numMatch);
    const saisie = saisiePenaliteAvecDuree(dto, regles);
    await this.controle.verifierPenalite(numMatch, saisie, regles);

    const penalite = await this.matchPenaliteRepo.create({
      numMatch,
      ...saisie,
    });

    emettreMatchLive(this.streamService, existing);
    return penalite;
  }
}
