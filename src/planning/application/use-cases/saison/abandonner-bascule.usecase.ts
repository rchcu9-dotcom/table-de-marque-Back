import { Injectable } from '@nestjs/common';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import { conflitSaison } from '../../services/saison-ta-guard.service';
import {
  BasculeSaisonDto,
  toBasculeSaisonDto,
} from '../../dto/saison/bascule-saison.dto';
import { chargerBascule } from './bascule-chargement';
import { Auteur } from './demarrer-bascule.usecase';

/** Abandon d'une bascule, possible seulement avant la purge (B5). Le dump reste en base (journal). */
@Injectable()
export class AbandonnerBasculeUseCase {
  constructor(private readonly basculeRepo: BasculeSaisonRepository) {}

  async execute(
    editionId: number,
    basculeId: number,
    auteur: Auteur,
  ): Promise<BasculeSaisonDto> {
    await chargerBascule(this.basculeRepo, editionId, basculeId, ['DUMP_OK']);
    const bascule = await this.basculeRepo.avancer(
      basculeId,
      ['DUMP_OK'],
      'ABANDONNEE',
      auteur,
    );
    if (!bascule) {
      throw conflitSaison(
        'BASCULE_ETAPE_HORS_ORDRE',
        "La bascule n'est plus à l'étape « dump réalisé » : abandon impossible après la purge.",
        { basculeId },
      );
    }
    return toBasculeSaisonDto(bascule);
  }
}
