import { Inject, Injectable } from '@nestjs/common';
import {
  classerMitraillette,
  fileMitraillette,
  ordreMitraillette,
} from '@/domain/challenge/services/mitraillette';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  CHALLENGE_MITRAILLETTE_REPOSITORY,
  ChallengeMitrailletteRepository,
  type GardienMitrailletteEquipe,
} from '../../domain/repositories/challenge-mitraillette.repository';
import {
  ChallengeSaisieContexteService,
  type ContexteSaisie,
} from '../services/challenge-saisie-contexte.service';
import type { MitrailletteDto } from '../dto/mitraillette.dto';

const identite = (g: GardienMitrailletteEquipe) => ({
  taJoueurId: g.taJoueurId,
  numero: g.numero,
  prenom: g.prenom,
  nom: g.nom,
  taEquipeId: g.taEquipeId,
  equipeNom: g.equipeNom,
  tempsGammesMs: g.tempsGammesMs,
});

/** Mitraillette : ordre de passage, gardien en piste et classement en direct. */
@Injectable()
export class GetMitrailletteUseCase {
  constructor(
    @Inject(CHALLENGE_MITRAILLETTE_REPOSITORY)
    private readonly repo: ChallengeMitrailletteRepository,
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly saisies: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
  ) {}

  async execute(): Promise<MitrailletteDto> {
    return this.construire(await this.contexte.pourLecture());
  }

  /** Construction sans revérifier le contexte (après une écriture). */
  async construire(ctx: ContexteSaisie): Promise<MitrailletteDto> {
    const [gardiens, { penaliteButS }] = await Promise.all([
      this.repo.listerGardiens(ctx.editionId),
      this.saisies.lireParametres(ctx.editionId),
    ]);
    return {
      editionId: ctx.editionId,
      saisieOuverte: ctx.saisieOuverte,
      penaliteButS,
      gardiens: ordreMitraillette(gardiens).map((g) => ({
        ...identite(g),
        statut: g.etat.statut,
        buts: g.etat.statut === 'SAISI' ? g.etat.buts : null,
      })),
      file: fileMitraillette(gardiens),
      classement: classerMitraillette(gardiens, penaliteButS).map((c) => ({
        ...identite(c.gardien),
        rang: c.rang,
        buts: c.buts,
        resultatMs: c.resultatMs,
      })),
    };
  }
}
