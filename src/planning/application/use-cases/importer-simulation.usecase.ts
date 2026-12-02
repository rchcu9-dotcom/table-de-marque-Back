import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  InscriptionEditionJourRepository,
  INSCRIPTION_EDITION_JOUR_REPOSITORY,
} from '../../domain/repositories/inscription-edition-jour.repository';
import {
  CreneauActiviteRepository,
  CRENEAU_ACTIVITE_REPOSITORY,
} from '../../domain/repositories/creneau-activite.repository';
import { GetParametresSportifsUseCase } from './get-parametres-sportifs.usecase';
import { GetActivitesCatalogueUseCase } from './activite-catalogue/get-activites-catalogue.usecase';
import { GetFormatGrapheUseCase } from './format-graphe/get-format-graphe.usecase';
import { EquipesSimulationService } from '../services/equipes-simulation.service';
import {
  ContexteVerification,
  VerificationPlanningService,
} from '../services/verification-planning.service';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import {
  DEFAULT_NB_PATINOIRES,
  delaiMinActiviteEffectif,
} from '../services/default-parametres';
import { lireFichierSimulation } from '../services/simulation-fichier';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';
import { mecaniqueGroupe } from '../../domain/entities/format/format-groupe.entity';

/**
 * Import d'un fichier JSON de simulation (spec
 * planning-import-export-simulation-json, §4) : contrôle contre l'édition,
 * revérification complète avec le même contexte que `POST /simuler`, puis
 * mise en cache comme simulation courante. Aucune écriture en base.
 */
@Injectable()
export class ImporterSimulationUseCase {
  constructor(
    @Inject(INSCRIPTION_EDITION_JOUR_REPOSITORY)
    private readonly joursRepository: InscriptionEditionJourRepository,
    @Inject(CRENEAU_ACTIVITE_REPOSITORY)
    private readonly creneauActiviteRepository: CreneauActiviteRepository,
    private readonly getParametresSportifs: GetParametresSportifsUseCase,
    private readonly getActivitesCatalogue: GetActivitesCatalogueUseCase,
    private readonly equipesSimulation: EquipesSimulationService,
    private readonly verificationPlanning: VerificationPlanningService,
    private readonly cache: PlanningSimulationCacheService,
    @Optional() private readonly getFormatGraphe?: GetFormatGrapheUseCase,
  ) {}

  async execute(
    editionId: number,
    fichier: unknown,
  ): Promise<SimulationResult> {
    const parametres = await this.getParametresSportifs.execute(editionId);
    const jours = await this.joursRepository.findByEdition(editionId);
    if (jours.length === 0) {
      throw new BadRequestException(
        "Import impossible : aucun jour de compétition n'est configuré pour cette édition.",
      );
    }
    const catalogue = await this.getActivitesCatalogue.execute(editionId);
    const creneaux =
      await this.creneauActiviteRepository.findLibresByEdition(editionId);

    const graphe = this.getFormatGraphe
      ? await this.getFormatGraphe.execute(editionId)
      : null;
    const grapheActif = graphe && graphe.phases.length > 0 ? graphe : null;

    // Sans format de compétition, l'effectif dépend du nb d'équipes cible
    // saisi à la simulation : celui du fichier le reproduit.
    const nbEquipesFichier =
      typeof fichier === 'object' &&
      fichier !== null &&
      Array.isArray((fichier as { equipes?: unknown }).equipes)
        ? (fichier as { equipes: unknown[] }).equipes.length
        : 0;
    const { equipes, nbNonSynchronisees } =
      await this.equipesSimulation.resoudre(
        editionId,
        nbEquipesFichier || parametres.nbPlacesMax,
        grapheActif,
      );

    const lecture = lireFichierSimulation(fichier, {
      editionId,
      equipes,
      jours,
      creneaux,
      libellesActivites: new Map(catalogue.map((a) => [a.id, a.label])),
    });
    if (!lecture.ok) {
      throw new BadRequestException(
        `Fichier de simulation refusé :\n${lecture.erreurs.join('\n')}`,
      );
    }
    const contenu = lecture.contenu;

    const contexte: ContexteVerification = {
      jours,
      delaiMinActivite: delaiMinActiviteEffectif(
        parametres.delaiMinActivite,
        catalogue,
      ),
      nbPatinoires: parametres.nbPatinoires ?? DEFAULT_NB_PATINOIRES,
      delaiClotureClassementMin: parametres.delaiClotureClassementMin,
      groupesPoule: new Set(
        (grapheActif?.groupes ?? [])
          .filter((g) => mecaniqueGroupe(g) !== 'MATCH_UNIQUE')
          .map((g) => g.id),
      ),
      nomsGroupes: new Map(
        (grapheActif?.groupes ?? []).map((g) => [g.id, g.nom]),
      ),
    };

    const violationsDetail = this.verificationPlanning.verifierDetail({
      matches: contenu.matches,
      activites: contenu.activites,
      equipes: contenu.equipes,
      surfacages: contenu.surfacages,
      ...contexte,
    });

    const result = new SimulationResult(
      randomUUID(),
      editionId,
      new Date(),
      contenu.score,
      violationsDetail.map((v) => v.message),
      contenu.equipes,
      contenu.matches,
      contenu.activites,
      { ...contenu.mode, nbNonSynchronisees },
      contenu.surfacages,
      violationsDetail,
    );

    this.cache.set(editionId, result, contexte);
    return result;
  }
}
