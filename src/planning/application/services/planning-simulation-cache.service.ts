import { Injectable } from '@nestjs/common';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';
import { ContexteVerification } from './verification-planning.service';

type EtatSimulation = {
  simulation: SimulationResult;
  /**
   * Contexte de vérification de la simulation (spec planning-violations-1,
   * A2) : gardé à côté du résultat et non dedans, pour ne pas partir dans la
   * réponse HTTP. `null` si l'appelant ne l'a pas fourni.
   */
  contexte: ContexteVerification | null;
};

type EntreeCache = EtatSimulation & {
  /**
   * État d'avant le dernier ajustement (spec planning-violations-4, J3), sur
   * un seul niveau. `null` après une nouvelle simulation ou une annulation.
   * Les SimulationResult étant immuables, une simple référence suffit.
   */
  precedent: EtatSimulation | null;
};

/**
 * Cache mémoire transitoire, jamais persisté (D14, cf. track de la spec).
 * Un seul slot par édition : relancer une simulation remplace simplement la
 * précédente (§3 de la spec), contexte de vérification compris. Perdu au
 * redémarrage du process — acceptable, une simulation non confirmée n'a
 * aucune valeur à conserver au-delà de la session de réglage en cours.
 */
@Injectable()
export class PlanningSimulationCacheService {
  private readonly parEdition = new Map<number, EntreeCache>();

  /** Nouvelle simulation : remplace la précédente et efface l'état annulable. */
  set(
    editionId: number,
    result: SimulationResult,
    contexte?: ContexteVerification,
  ): void {
    this.parEdition.set(editionId, {
      simulation: result,
      contexte: contexte ? copierContexte(contexte) : null,
      precedent: null,
    });
  }

  /**
   * Ajustement (spec planning-violations-4, J3) : l'entrée courante devient
   * l'état précédent (un seul niveau), puis elle est remplacée.
   */
  enregistrerAjustement(
    editionId: number,
    result: SimulationResult,
    contexte?: ContexteVerification,
  ): void {
    const courante = this.parEdition.get(editionId);
    this.parEdition.set(editionId, {
      simulation: result,
      contexte: contexte ? copierContexte(contexte) : null,
      precedent: courante
        ? { simulation: courante.simulation, contexte: courante.contexte }
        : null,
    });
  }

  /**
   * Restaure l'état d'avant le dernier ajustement et le renvoie ; `null` si
   * la simulation n'est pas la courante ou s'il n'y a rien à annuler.
   */
  annulerAjustement(
    editionId: number,
    simulationId: string,
  ): SimulationResult | null {
    const entree = this.parEdition.get(editionId);
    if (!entree || entree.simulation.id !== simulationId) return null;
    if (!entree.precedent) return null;
    this.parEdition.set(editionId, { ...entree.precedent, precedent: null });
    return entree.precedent.simulation;
  }

  peutAnnuler(editionId: number, simulationId: string): boolean {
    const entree = this.parEdition.get(editionId);
    return (
      entree != null &&
      entree.simulation.id === simulationId &&
      entree.precedent != null
    );
  }

  get(editionId: number): SimulationResult | null {
    return this.parEdition.get(editionId)?.simulation ?? null;
  }

  getById(editionId: number, simulationId: string): SimulationResult | null {
    const current = this.get(editionId);
    if (!current || current.id !== simulationId) return null;
    return current;
  }

  /** Contexte de la simulation courante si son id correspond, sinon `null` (A3). */
  getContexteVerification(
    editionId: number,
    simulationId: string,
  ): ContexteVerification | null {
    const entree = this.parEdition.get(editionId);
    if (!entree || entree.simulation.id !== simulationId) return null;
    return entree.contexte;
  }

  clear(editionId: number): void {
    this.parEdition.delete(editionId);
  }
}

/**
 * Copie défensive (A4) : le Set des groupes poule et la Map des noms de
 * groupe (spec planning-violations-2, M7) sont recopiés, seulement s'ils sont
 * présents ; jours et matrice ne sont jamais modifiés par la vérification et
 * restent partagés.
 */
function copierContexte(contexte: ContexteVerification): ContexteVerification {
  return {
    ...contexte,
    ...(contexte.groupesPoule
      ? { groupesPoule: new Set(contexte.groupesPoule) }
      : {}),
    ...(contexte.nomsGroupes
      ? { nomsGroupes: new Map(contexte.nomsGroupes) }
      : {}),
  };
}
