import { Injectable } from '@nestjs/common';
import { slugifyTeamName } from '@/infrastructure/persistence/mysql/mysql-utils';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import {
  BasculeConcurrenteError,
  SaisonTaRepository,
} from '../../../domain/repositories/saison-ta.repository';
import { TaCacheInvalidator } from '../../../domain/repositories/ta-cache-invalidator';
import {
  EquipeAPlacer,
  PlanSynchro,
  planifierSynchro,
} from '../../../domain/saison/synchro-equipes';
import {
  JoueurDossierSource,
  PlanSynchroJoueurs,
  planifierSynchroJoueurs,
} from '../../../domain/saison/synchro-joueurs';
import { VolumesEquipes } from '../../../domain/saison/bascule-saison.entity';
import { EquipesSimulationService } from '../../services/equipes-simulation.service';
import { ResoudreSlotsEquipesService } from '../../services/resoudre-slots-equipes.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import {
  SaisonTaGuardService,
  conflitSaison,
} from '../../services/saison-ta-guard.service';
import { GetFormatGrapheUseCase } from '../format-graphe/get-format-graphe.usecase';
import { GetParametresSportifsUseCase } from '../get-parametres-sportifs.usecase';
import { SynchroEquipesResultDto } from '../../dto/saison/synchro-equipes-result.dto';
import {
  BasculeSaisonDto,
  toBasculeSaisonDto,
} from '../../dto/saison/bascule-saison.dto';
import { chargerBascule } from './bascule-chargement';
import { Auteur } from './demarrer-bascule.usecase';

/**
 * Étape 3 de l'assistant (B8) et mode rejouable : crée, relie ou met à jour
 * les ta_equipes des équipes retenues pour la phase 1, supprime les lignes
 * non engagées et non référencées par TA_MATCHS, puis résout les slots
 * `ref:` / `libre:` déjà confirmés (B9).
 */
@Injectable()
export class SynchroniserEquipesUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly basculeRepo: BasculeSaisonRepository,
    private readonly saisonRepo: SaisonTaRepository,
    private readonly guard: SaisonTaGuardService,
    private readonly equipesSimulation: EquipesSimulationService,
    private readonly getFormatGraphe: GetFormatGrapheUseCase,
    private readonly getParametresSportifs: GetParametresSportifsUseCase,
    private readonly resoudreSlots: ResoudreSlotsEquipesService,
    private readonly caches: TaCacheInvalidator,
    private readonly simulationCache: PlanningSimulationCacheService,
  ) {}

  /** Étape 3 d'une bascule (PURGEE, ou EQUIPES_SYNCHRONISEES pour rejouer avant confirmation). */
  async executerEtape(
    editionId: number,
    basculeId: number,
    auteur: Auteur,
  ): Promise<BasculeSaisonDto> {
    await chargerBascule(this.basculeRepo, editionId, basculeId, [
      'PURGEE',
      'EQUIPES_SYNCHRONISEES',
    ]);
    await this.synchroniser(editionId, basculeId, auteur);
    return toBasculeSaisonDto(
      await chargerBascule(this.basculeRepo, editionId, basculeId),
    );
  }

  /** Mode rejouable (B8) : uniquement quand l'édition a explicitement la main sur les TA_*. */
  async executerRejouable(
    editionId: number,
    auteur: Auteur,
  ): Promise<SynchroEquipesResultDto> {
    const enCours = await this.basculeRepo.enCours();
    if (
      enCours &&
      enCours.editionId === editionId &&
      enCours.statut !== 'DUMP_OK'
    ) {
      return this.synchroniser(editionId, enCours.id, auteur);
    }
    const proprietaire = await this.guard.editionProprietaire(enCours);
    if (proprietaire !== editionId) {
      throw conflitSaison(
        'SAISON_TA_AUTRE_EDITION',
        proprietaire == null
          ? "Aucune bascule de saison n'a encore donné la main sur les tables du tournoi à cette édition : utilisez « Préparer la nouvelle saison »."
          : `Les tables du tournoi appartiennent à l'édition n° ${proprietaire} : resynchronisation impossible pour cette édition.`,
        { editionProprietaireId: proprietaire },
      );
    }
    return this.synchroniser(editionId, null, auteur);
  }

  private async synchroniser(
    editionId: number,
    basculeId: number | null,
    auteur: Auteur,
  ): Promise<SynchroEquipesResultDto> {
    await this.assertTournoiNonDemarre(editionId);

    const equipes = await this.equipesAPlacer(editionId);
    const [existantes, referencees, joueursTa] = await Promise.all([
      this.saisonRepo.listerEquipes(),
      this.saisonRepo.idsEquipesReferencees(),
      this.saisonRepo.listerJoueurs(),
    ]);
    const plan = planifierSynchro(
      equipes,
      existantes,
      referencees,
      slugifyTeamName,
    );

    // Joueurs des dossiers (spec cloture-1, J2) : équipes du référentiel seulement.
    const clesRef = equipes
      .filter((e) => e.equipeRefId != null)
      .map((e) => e.cle);
    const planJoueurs = planifierSynchroJoueurs({
      joueurs: await this.joueursDesDossiers(editionId, equipes),
      existantes: joueursTa,
      taIdParCle: plan.taIdParCle,
      clesSynchronisees: clesRef,
      equipesSupprimees: plan.supprimer,
    });
    const volumes = volumesDuPlan(plan, planJoueurs);

    try {
      await this.saisonRepo.appliquerSynchro(
        plan,
        planJoueurs,
        basculeId != null ? { basculeId, volumes, auteur } : null,
      );
    } catch (err) {
      if (err instanceof BasculeConcurrenteError) {
        throw conflitSaison('BASCULE_ETAPE_HORS_ORDRE', err.message, {
          basculeId,
        });
      }
      throw err;
    }

    const nomParTaId = new Map<number, string>([
      ...plan.creer.map((c) => [c.id, c.equipe] as [number, string]),
      ...plan.mettreAJour.map((m) => [m.id, m.equipe] as [number, string]),
    ]);
    const nbSlotsResolus = await this.resoudreSlots.resoudre(
      editionId,
      plan.taIdParCle,
      nomParTaId,
    );
    if (basculeId != null) {
      await this.basculeRepo.majChamps(basculeId, { nbSlotsResolus });
    }

    this.simulationCache.clear(editionId);
    await this.caches.invaliderTout();
    return { editionId, basculeId, volumes, nbSlotsResolus };
  }

  /** R2 / J8 : après le lancement, les performances saisies sont protégées. */
  private async assertTournoiNonDemarre(editionId: number): Promise<void> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { etape: true },
    });
    if (edition?.etape === 'TOURNOI_DEMARRE') {
      throw conflitSaison(
        'SYNCHRO_TOURNOI_DEMARRE',
        'Le tournoi a démarré : les joueurs des challenges ne sont plus synchronisés depuis les dossiers.',
        { editionId },
      );
    }
  }

  /**
   * Joueurs des dossiers des équipes `ref:` (une inscription par équipe du
   * référentiel et par édition, un dossier par inscription au plus).
   */
  private async joueursDesDossiers(
    editionId: number,
    equipes: EquipeAPlacer[],
  ): Promise<JoueurDossierSource[]> {
    const refIds = equipes
      .map((e) => e.equipeRefId)
      .filter((id): id is number => id != null);
    if (refIds.length === 0) return [];
    const inscriptions = await this.prisma.inscInscription.findMany({
      where: { editionId, equipeRefId: { in: refIds } },
      select: {
        equipeRefId: true,
        dossier: {
          select: {
            joueurs: {
              select: {
                id: true,
                nom: true,
                prenom: true,
                numero: true,
                poste: true,
              },
            },
          },
        },
      },
    });
    return inscriptions.flatMap((i) =>
      (i.dossier?.joueurs ?? []).map((j) => ({
        cleEquipe: `ref:${i.equipeRefId}`,
        dossierJoueurId: j.id,
        nom: j.nom,
        prenom: j.prenom,
        numero: j.numero,
        poste: j.poste,
      })),
    );
  }

  /**
   * Équipes qui jouent la phase 1 : la même résolution que la simulation
   * (places affectées, puis retenues non placées), sans les fictives.
   * Clé `ref:<equipeRefId>` pour le référentiel, `libre:<placeId>` pour une équipe libre.
   */
  private async equipesAPlacer(editionId: number): Promise<EquipeAPlacer[]> {
    const [parametres, grapheCharge] = await Promise.all([
      this.getParametresSportifs.execute(editionId),
      this.getFormatGraphe.execute(editionId),
    ]);
    const graphe = grapheCharge.phases.length > 0 ? grapheCharge : null;
    const { equipes, affectationParPlace } =
      await this.equipesSimulation.resoudre(
        editionId,
        parametres.nbPlacesMax,
        graphe,
      );
    const parRefSimulation = new Map(equipes.map((e) => [e.ref, e]));

    const refIds = [
      ...new Set(
        equipes
          .map((e) => e.equipeRefId)
          .filter((id): id is number => id != null),
      ),
    ];
    const referentiel = refIds.length
      ? await this.prisma.inscEquipeReferentiel.findMany({
          where: { id: { in: refIds } },
          select: { id: true, nom: true },
        })
      : [];
    const nomRef = new Map(referentiel.map((r) => [r.id, r.nom]));

    const resultat = new Map<string, EquipeAPlacer>();
    const ajouterRef = (equipeRefId: number, nomParDefaut: string) =>
      resultat.set(`ref:${equipeRefId}`, {
        cle: `ref:${equipeRefId}`,
        equipeRefId,
        nom: nomRef.get(equipeRefId) ?? nomParDefaut,
      });

    for (const [placeId, ref] of affectationParPlace) {
      const e = parRefSimulation.get(ref);
      if (!e || e.fictive) continue;
      if (e.equipeRefId != null) ajouterRef(e.equipeRefId, e.nom);
      else
        resultat.set(`libre:${placeId}`, {
          cle: `libre:${placeId}`,
          equipeRefId: null,
          nom: e.nom,
        });
    }
    // Moteur legacy (sans graphe) : pas de places, toutes les retenues du référentiel.
    for (const e of equipes) {
      if (
        !e.fictive &&
        e.equipeRefId != null &&
        !resultat.has(`ref:${e.equipeRefId}`)
      ) {
        ajouterRef(e.equipeRefId, e.nom);
      }
    }
    return [...resultat.values()];
  }
}

export function volumesDuPlan(
  plan: PlanSynchro,
  planJoueurs?: PlanSynchroJoueurs,
): VolumesEquipes {
  const liees = plan.mettreAJour.filter((m) => m.lieeParNom).length;
  return {
    ...(planJoueurs
      ? {
          joueurs: {
            crees: planJoueurs.creer.length,
            misAJour: planJoueurs.mettreAJour.length,
            supprimes: planJoueurs.supprimer.length,
            conservesAvecPerformances: planJoueurs.conserver.length,
            postesInconnus: planJoueurs.postesInconnus,
            total: planJoueurs.total,
          },
        }
      : {}),
    creees: plan.creer.length,
    liees,
    misesAJour: plan.mettreAJour.length - liees,
    supprimees: plan.supprimer.length,
    equipes: [
      ...plan.creer.map((c) => ({
        cle: c.cle,
        taEquipeId: c.id,
        nom: c.equipe,
        action: 'CREEE' as const,
      })),
      ...plan.mettreAJour.map((m) => ({
        cle: m.cle,
        taEquipeId: m.id,
        nom: m.equipe,
        action: m.lieeParNom ? ('LIEE' as const) : ('MISE_A_JOUR' as const),
      })),
    ],
  };
}
