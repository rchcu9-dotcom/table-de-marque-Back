import { Inject, Injectable } from '@nestjs/common';
import {
  AGENDA_GLACE_REPOSITORY,
  AgendaGlaceRepository,
} from '../../domain/repositories/agenda-glace.repository';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import { AgendaGlaceItem, toAgendaView } from '../mappers/agenda-glace.view';

/** Agenda complet de la glace (matchs et surfaçages) avec l'état live de chaque match. */
@Injectable()
export class GetAgendaGlaceUseCase {
  constructor(
    @Inject(AGENDA_GLACE_REPOSITORY)
    private readonly agendaRepo: AgendaGlaceRepository,
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
  ) {}

  async execute(): Promise<AgendaGlaceItem[]> {
    const [lignes, lives] = await Promise.all([
      this.agendaRepo.findLignes(),
      this.matchLiveRepo.findAll(),
    ]);
    return toAgendaView(lignes, lives);
  }
}
