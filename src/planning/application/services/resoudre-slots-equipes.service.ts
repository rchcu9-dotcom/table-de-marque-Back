import { Inject, Injectable } from '@nestjs/common';
import {
  PLANNING_MATCH_SLOT_REPOSITORY,
  PlanningMatchSlotRepository,
} from '../../domain/repositories/planning-match-slot.repository';
import {
  PLANNING_MATCH_WRITER,
  PlanningMatchWriter,
} from '../../domain/repositories/planning-match-writer.repository';
import { parseEquipePlaceholder } from './placeholder-ref.parser';

/**
 * Résolution des slots d'équipes non synchronisées (spec §2.3, architecture B9) :
 * un côté de match confirmé avec une ref `ref:<equipeRefId>` ou
 * `libre:<placeId>` (équipe placée sans fiche ta_equipes) reçoit l'équipe
 * créée ou liée par la synchronisation. Le résolveur automatique (poules,
 * vainqueurs) n'y touche jamais : ces slots n'ont ni pouleCode ni numMatchSource.
 */
@Injectable()
export class ResoudreSlotsEquipesService {
  constructor(
    @Inject(PLANNING_MATCH_SLOT_REPOSITORY)
    private readonly slots: PlanningMatchSlotRepository,
    @Inject(PLANNING_MATCH_WRITER)
    private readonly writer: PlanningMatchWriter,
  ) {}

  /** Rend le nombre de slots résolus. `nomParTaId` : nom écrit dans TA_MATCHS. */
  async resoudre(
    editionId: number,
    taIdParCle: Map<string, number>,
    nomParTaId: Map<number, string>,
  ): Promise<number> {
    const slots = await this.slots.findAllByEdition(editionId);
    let nb = 0;
    for (const slot of slots) {
      if (slot.resolu || !parseEquipePlaceholder(slot.ref)) continue;
      const taId = taIdParCle.get(slot.ref);
      if (taId == null) continue;
      const nom = nomParTaId.get(taId) ?? slot.libellePlaceholder;
      await this.writer.resoudreSlot(slot.numMatch, slot.cote, taId, nom);
      await this.slots.marquerResolu(slot.id, taId, nom, false);
      nb++;
    }
    return nb;
  }
}
