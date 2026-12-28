import { Inject, Injectable, Logger } from '@nestjs/common';
import { GetCreneauxActivitePublicsUseCase } from '@/planning/application/use-cases/tournoi-public/get-creneaux-activite-publics.usecase';
import { estActiviteChallenge } from '@/planning/domain/structure/structure-commun';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  construireFil,
  type CreneauChallenge,
  type FilChallenge,
} from '../../domain/fil-equipes';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { erreurs } from '../challenge-saisie.errors';

/**
 * Fil des équipes du challenge J1 : créneaux challenge publiés du J1 (planning),
 * sinon repli sur l'ordre des équipes (`ta_classement.CHALLENGE_SAMEDI`).
 */
@Injectable()
export class GetFilChallengeUseCase {
  private readonly logger = new Logger(GetFilChallengeUseCase.name);

  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    private readonly creneaux: GetCreneauxActivitePublicsUseCase,
  ) {}

  async execute(): Promise<FilChallenge> {
    const ctx = await this.contexte.pourLecture();
    if (!(await this.repo.passagesDisponibles())) {
      throw erreurs.passagesIndisponibles();
    }
    const [creneaux, equipesRepli, passages] = await Promise.all([
      this.creneauxChallengeJ1(),
      this.repo.listerEquipes(),
      this.repo.lirePassages(ctx.editionId),
    ]);
    return construireFil({ creneaux, equipesRepli, passages });
  }

  /** Une erreur du planning ne bloque pas la saisie : on bascule sur le repli. */
  private async creneauxChallengeJ1(): Promise<CreneauChallenge[]> {
    try {
      const tous = await this.creneaux.execute();
      return tous.flatMap((c) =>
        c.jour === 'J1' &&
        c.equipeId != null &&
        estActiviteChallenge(c.activiteLabel)
          ? [
              {
                equipeId: c.equipeId,
                equipeNom: c.equipeNom,
                debut: c.debut,
                fin: c.fin,
              },
            ]
          : [],
      );
    } catch (err) {
      this.logger.warn(
        `Créneaux challenge illisibles, repli sur l'ordre des équipes : ${String(err)}`,
      );
      return [];
    }
  }
}
