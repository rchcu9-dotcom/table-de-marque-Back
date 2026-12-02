import { Injectable } from '@nestjs/common';
import { SynchroniserEquipesUseCase } from '../use-cases/saison/synchroniser-equipes.usecase';
import { Auteur } from '../use-cases/saison/demarrer-bascule.usecase';
import { SynchroEquipesResultDto } from '../dto/saison/synchro-equipes-result.dto';

/**
 * Point d'entrée unique « synchroniser maintenant » les fiches équipes et les
 * joueurs des dossiers vers ta_equipes / ta_joueurs (spec cloture-1, R4 / J10).
 * Appelé par la publication du planning et le lancement du tournoi (feature
 * cloture-2). Mêmes conditions que le mode rejouable : l'édition doit avoir la
 * main sur les TA_* (409 SAISON_TA_AUTRE_EDITION), et le tournoi ne doit pas
 * avoir démarré (409 SYNCHRO_TOURNOI_DEMARRE).
 */
@Injectable()
export class SynchroniserRostersService {
  constructor(
    private readonly synchroniserEquipes: SynchroniserEquipesUseCase,
  ) {}

  synchroniser(
    editionId: number,
    auteur: Auteur = { utilisateurId: null, auteurEmail: null },
  ): Promise<SynchroEquipesResultDto> {
    return this.synchroniserEquipes.executerRejouable(editionId, auteur);
  }
}
