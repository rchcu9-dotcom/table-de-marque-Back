import { PlageEdition } from '../saison/plage-edition';
import { StatsMatchsTa } from '../saison/diagnostic-saison';
import { TableComplement, TableDump } from '../saison/dump-ta';
import { LigneTaEquipe, PlanSynchro } from '../saison/synchro-equipes';
import { LigneTaJoueur, PlanSynchroJoueurs } from '../saison/synchro-joueurs';
import { VolumesEquipes } from '../saison/bascule-saison.entity';

/**
 * Accès aux tables legacy TA_* (et match_*, planning_match_slots) pour la
 * bascule de saison (architecture B2, B7, B8). Les écritures sont faites en
 * une transaction qui fait aussi avancer la ligne de bascule, avec une
 * condition sur son statut : un double clic ne purge jamais deux fois.
 */
export abstract class SaisonTaRepository {
  /** Matchs de TA_MATCHS hors de la plage (comparaison SQL sur DATEHEURE naïf). */
  abstract statsMatchs(plage: PlageEdition): Promise<StatsMatchsTa>;
  abstract compteurs(): Promise<Record<TableDump, number>>;
  /** Lignes des tables vidées en plus des TA_* (dump complet, restauration). */
  abstract lireComplements(): Promise<Record<TableComplement, unknown[]>>;
  /**
   * Transaction B7 : vide les tables de la saison sortante et passe la
   * bascule `basculeId` de DUMP_OK à PURGEE. Lève BasculeConcurrenteError si
   * la bascule n'est plus en DUMP_OK. Rend le nombre de lignes supprimées par table.
   */
  abstract purger(
    basculeId: number,
    auteur: { utilisateurId: number | null; auteurEmail: string | null },
  ): Promise<Record<string, number>>;
  abstract listerEquipes(): Promise<LigneTaEquipe[]>;
  /** ta_equipes.ID référencés par EQUIPE_ID1/EQUIPE_ID2 de TA_MATCHS. */
  abstract idsEquipesReferencees(): Promise<Set<number>>;
  /** Lignes ta_joueurs (identité + indicateur de performances saisies, J6). */
  abstract listerJoueurs(): Promise<LigneTaJoueur[]>;
  /**
   * Transaction B8 : applique le plan sur ta_equipes, et le plan joueurs sur
   * ta_joueurs (spec cloture-1, J1). Avec `basculeId`, fait aussi passer la
   * bascule de PURGEE (ou EQUIPES_SYNCHRONISEES) à EQUIPES_SYNCHRONISEES, en
   * y écrivant les volumes.
   */
  abstract appliquerSynchro(
    plan: PlanSynchro,
    planJoueurs: PlanSynchroJoueurs,
    journal: {
      basculeId: number;
      volumes: VolumesEquipes;
      auteur: { utilisateurId: number | null; auteurEmail: string | null };
    } | null,
  ): Promise<void>;
}

/** La ligne de bascule a changé de statut entre la lecture et l'écriture (double clic, autre onglet). */
export class BasculeConcurrenteError extends Error {}
