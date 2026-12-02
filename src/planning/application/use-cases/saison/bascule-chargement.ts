import { NotFoundException } from '@nestjs/common';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import {
  BasculeSaison,
  StatutBascule,
} from '../../../domain/saison/bascule-saison.entity';
import { conflitSaison } from '../../services/saison-ta-guard.service';

/** Charge la bascule `basculeId` de l'édition et vérifie son étape (B5 : 409 BASCULE_ETAPE_HORS_ORDRE). */
export async function chargerBascule(
  repo: BasculeSaisonRepository,
  editionId: number,
  basculeId: number,
  statutsAttendus?: StatutBascule[],
): Promise<BasculeSaison> {
  const bascule = await repo.trouver(basculeId);
  if (!bascule || bascule.editionId !== editionId) {
    throw new NotFoundException(
      `Bascule ${basculeId} introuvable pour l'édition ${editionId}`,
    );
  }
  if (statutsAttendus && !statutsAttendus.includes(bascule.statut)) {
    throw conflitSaison(
      'BASCULE_ETAPE_HORS_ORDRE',
      `Étape impossible : la bascule est à l'état ${bascule.statut} (attendu : ${statutsAttendus.join(' ou ')}).`,
      { statut: bascule.statut, statutsAttendus },
    );
  }
  return bascule;
}
