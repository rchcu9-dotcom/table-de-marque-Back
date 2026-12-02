import { Injectable } from '@nestjs/common';
import { PlanningPrismaService } from '../../infrastructure/persistence/planning-prisma.service';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import {
  estRetenuePourSimulation,
  placesAffectablesPhase1,
} from '../../domain/regles/equipes-retenues';
import { cleNom } from '../../domain/saison/synchro-equipes';

export type ResolutionEquipes = {
  equipes: EquipeSimulation[];
  nbReel: number;
  nbFictif: number;
  /**
   * Moteur graphe uniquement : place ALIAS de Phase 1 → ref de l'équipe qui
   * l'occupe (affectation manuelle, sinon complément). Vide sans graphe.
   */
  affectationParPlace: Map<number, string>;
  /** Équipes réelles sans ligne ta_equipes (refs `ref:` / `libre:`). */
  nbNonSynchronisees: number;
};

const fictive = (n: number) =>
  new EquipeSimulation(`fictive:${n}`, `Équipe ${n}`, true, null);

/**
 * Résolution des équipes d'une simulation (spec §2.4-2.5, architecture A5-A7).
 *
 * Équipes retenues : inscriptions de l'édition dont le statut est retenu
 * (estRetenuePourSimulation, tout sauf LISTE_ATTENTE/REFUSEE), plus les
 * équipes placées à la main (référentiel ou libres), quel que soit leur statut.
 *
 * Ref : `real:<taEquipeId>` si une ligne ta_equipes est liée au référentiel,
 * sinon `ref:<equipeRefId>` ; `libre:<placeId>` ; `fictive:<n>`.
 *
 * Avec un graphe : chaque place affectée garde son équipe, les places vides
 * reçoivent les retenues non placées (ordre d'inscription), puis des fictives.
 * Sans graphe (moteur legacy) : retenues puis fictives jusqu'à nbEquipesCible.
 */
@Injectable()
export class EquipesSimulationService {
  constructor(private readonly prisma: PlanningPrismaService) {}

  async resoudre(
    editionId: number,
    nbEquipesCible: number,
    graphe: FormatGraphe | null = null,
  ): Promise<ResolutionEquipes> {
    const places = graphe ? placesAffectablesPhase1(graphe) : [];

    const inscriptions = await this.prisma.inscInscription.findMany({
      where: { editionId, equipeRefId: { not: null } },
      select: { equipeRefId: true, statut: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const refsPlacees = new Set(
      places.map((p) => p.equipeRefId).filter((id): id is number => id != null),
    );
    const refsRetenuesNonPlacees = inscriptions
      .filter((i) => estRetenuePourSimulation(i.statut))
      .map((i) => i.equipeRefId as number)
      .filter((id) => !refsPlacees.has(id));

    const idsUtiles = [...new Set([...refsPlacees, ...refsRetenuesNonPlacees])];
    const equipeParRef = await this.equipesDuReferentiel(idsUtiles);

    if (!graphe) {
      const reelles = refsRetenuesNonPlacees
        .map((id) => equipeParRef.get(id))
        .filter((e): e is EquipeSimulation => e != null);
      const nbFictif = Math.max(0, nbEquipesCible - reelles.length);
      const fictives = Array.from({ length: nbFictif }, (_, i) =>
        fictive(i + 1),
      );
      return this.resultat([...reelles, ...fictives], new Map());
    }

    // 1. Places affectées à la main. Une équipe libre dont le nom existe déjà
    // dans ta_equipes (ligne non liée au référentiel, créée par la
    // synchronisation de saison) est jouée en `real:` (architecture B9).
    const taLibresParNom = await this.taEquipesLibresParNom(places);
    const affectationParPlace = new Map<number, string>();
    const placees: EquipeSimulation[] = [];
    for (const place of places) {
      let equipe: EquipeSimulation | undefined;
      if (place.equipeRefId != null)
        equipe = equipeParRef.get(place.equipeRefId);
      else if (place.equipeLibelle != null) {
        const ta = taLibresParNom.get(cleNom(place.equipeLibelle));
        equipe = ta
          ? new EquipeSimulation(`real:${ta.id}`, ta.equipe, false, ta.id)
          : new EquipeSimulation(
              `libre:${place.id}`,
              place.equipeLibelle,
              false,
              null,
            );
      }
      if (equipe) {
        affectationParPlace.set(place.id, equipe.ref);
        placees.push(equipe);
      }
    }

    // 2. Places vides : retenues non placées, puis fictives.
    const file = refsRetenuesNonPlacees
      .map((id) => equipeParRef.get(id))
      .filter((e): e is EquipeSimulation => e != null);
    const completes: EquipeSimulation[] = [];
    let numeroFictive = 0;
    for (const place of places) {
      if (affectationParPlace.has(place.id)) continue;
      const equipe = file.shift() ?? fictive(++numeroFictive);
      affectationParPlace.set(place.id, equipe.ref);
      completes.push(equipe);
    }

    // Les retenues en surnombre (plus d'équipes que de places) ne jouent pas :
    // elles restent hors simulation (aucun repas/challenge planifié pour elles).
    return this.resultat([...placees, ...completes], affectationParPlace);
  }

  private resultat(
    equipes: EquipeSimulation[],
    affectationParPlace: Map<number, string>,
  ): ResolutionEquipes {
    const nbFictif = equipes.filter((e) => e.fictive).length;
    return {
      equipes,
      nbReel: equipes.length - nbFictif,
      nbFictif,
      affectationParPlace,
      nbNonSynchronisees: equipes.filter(
        (e) => !e.fictive && e.equipeId == null,
      ).length,
    };
  }

  /** Lignes ta_equipes sans EQUIPE_REF_ID, par nom normalisé (la plus récente gagne). */
  private async taEquipesLibresParNom(
    places: { equipeRefId: number | null; equipeLibelle: string | null }[],
  ): Promise<Map<string, { id: number; equipe: string }>> {
    const parNom = new Map<string, { id: number; equipe: string }>();
    if (!places.some((p) => p.equipeRefId == null && p.equipeLibelle != null))
      return parNom;
    const lignes = await this.prisma.taEquipe.findMany({
      where: { equipeRefId: null },
      select: { id: true, equipe: true },
      orderBy: { id: 'asc' },
    });
    for (const l of lignes) parNom.set(cleNom(l.equipe), l);
    return parNom;
  }

  /** Une EquipeSimulation par equipeRefId : `real:` si ta_equipes existe, sinon `ref:`. */
  private async equipesDuReferentiel(
    ids: number[],
  ): Promise<Map<number, EquipeSimulation>> {
    const parRef = new Map<number, EquipeSimulation>();
    if (ids.length === 0) return parRef;

    const [taEquipes, referentiel] = await Promise.all([
      this.prisma.taEquipe.findMany({
        where: { equipeRefId: { in: ids } },
        select: { id: true, equipe: true, equipeRefId: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.inscEquipeReferentiel.findMany({
        where: { id: { in: ids } },
        select: { id: true, nom: true },
      }),
    ]);
    const nomParRef = new Map(referentiel.map((r) => [r.id, r.nom]));
    // En cas de doublon ta_equipes pour un même référentiel, la plus récente gagne.
    const taParRef = new Map<number, { id: number; equipe: string }>();
    for (const ta of taEquipes) {
      if (ta.equipeRefId != null) taParRef.set(ta.equipeRefId, ta);
    }

    for (const id of ids) {
      const ta = taParRef.get(id);
      if (ta) {
        parRef.set(
          id,
          new EquipeSimulation(`real:${ta.id}`, ta.equipe, false, ta.id, id),
        );
      } else {
        const nom = nomParRef.get(id);
        if (nom != null)
          parRef.set(
            id,
            new EquipeSimulation(`ref:${id}`, nom, false, null, id),
          );
      }
    }
    return parRef;
  }
}
