import { EquipeSimulation } from './equipe-simulation.entity';
import { MatchGenere } from './match-genere.entity';
import { SurfacageGenere } from './surfacage-genere.entity';
import { ViolationPlanning } from './violation-planning.entity';

export type ActiviteGeneree = {
  creneauId: number;
  activiteId: number;
  activiteLabel: string;
  equipeRef: string;
  equipeNom: string;
  debut: Date;
  fin: Date;
};

export type ScoreSimulation = {
  penalty: number;
  slack: number;
};

export type SimulationMode = {
  parametresParDefautUtilises: string[]; // libellés des champs non confirmés (valeurs par défaut du script legacy)
  effectifComplete: boolean; // true si des équipes fictives ont été ajoutées
  /** Équipes réelles sans ligne ta_equipes (créées à la synchronisation de la saison, feature 4). */
  nbNonSynchronisees?: number;
  /**
   * Nb d'équipes cible demandé mais sans effet : avec un format de compétition
   * (graphe), l'effectif est fixé par les places de la Phase 1. Absent sinon.
   */
  nbEquipesCibleIgnore?: { demande: number; nbPlacesFormat: number };
};

export class SimulationResult {
  constructor(
    public readonly id: string,
    public readonly editionId: number,
    public readonly generatedAt: Date,
    public readonly score: ScoreSimulation,
    public readonly violations: string[],
    public readonly equipes: EquipeSimulation[],
    public readonly matches: MatchGenere[],
    public readonly activites: ActiviteGeneree[],
    public readonly mode: SimulationMode,
    /** Surfaçages (O10) : liste dédiée, écrits en lignes SURFACAGE à la confirmation. */
    public readonly surfacages: SurfacageGenere[] = [],
    /**
     * Violations structurées (spec planning-violations-3, S7), dans l'ordre de
     * `violations` : `violationsDetail[i].message === violations[i]`.
     */
    public readonly violationsDetail: ViolationPlanning[] = [],
  ) {}
}
