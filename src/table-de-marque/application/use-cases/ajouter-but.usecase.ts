import { Inject, Injectable } from '@nestjs/common';
import { MatchLive } from '../../domain/entities/match-live.entity';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_BUT_REPOSITORY,
  MatchButRepository,
} from '../../domain/repositories/match-but.repository';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { AjouterButDto } from '../dto/ajouter-but.dto';
import { chargerMatchSaisissable } from '../services/match-saisissable';
import { ReglesMatchService } from '../services/regles-match.service';
import { ControleSaisieService } from '../services/controle-saisie.service';
import { emettreMatchLive } from '../services/emettre-match-live';

@Injectable()
export class AjouterButUseCase {
  constructor(
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    @Inject(MATCH_BUT_REPOSITORY)
    private readonly matchButRepo: MatchButRepository,
    private readonly streamService: MatchStreamService,
    private readonly reglesService: ReglesMatchService,
    private readonly controle: ControleSaisieService,
  ) {}

  async execute(numMatch: number, dto: AjouterButDto): Promise<MatchLive> {
    await chargerMatchSaisissable(this.matchLiveRepo, numMatch);
    const regles = await this.reglesService.getRegles(numMatch);
    await this.controle.verifierBut(numMatch, dto, regles);

    await this.matchButRepo.create({
      numMatch,
      equipeId: dto.equipeId,
      buteurId: dto.buteurId,
      assist1Id: dto.assist1Id ?? null,
      assist2Id: dto.assist2Id ?? null,
      tempsJeuSecondes: dto.tempsJeuSecondes,
    });

    const updated = await this.matchLiveRepo.recomputeScore(numMatch);
    emettreMatchLive(this.streamService, updated);
    return updated;
  }
}
