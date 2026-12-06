import type {
  EntreeJour,
  EntreeStructure,
} from '../structure/structure-tournoi';
import type { DonneesCreneaux } from '../structure/creneaux-publics';
import type { EntreeClassementsGroupes } from '../structure/classements-groupes';

export const TOURNOI_PUBLIC_READER = Symbol('TOURNOI_PUBLIC_READER');

/** Données lues pour les classements de groupe (spec tournoi-5v5-selon-formule-sportive, A4). */
export type DonneesClassementsGroupes = Pick<
  EntreeClassementsGroupes,
  'matchs' | 'nomParEquipeId' | 'logoParNom'
>;

/**
 * Seule lecture qui croise inscription, planning et TA_* pour la structure
 * publique du tournoi (Arch D2). **Aucune écriture.** Le repli legacy
 * (`legacy`) n'est rempli que si l'édition n'a ni créneau affecté ni graphe.
 */
export abstract class TournoiPublicReader {
  abstract lireStructure(
    editionId: number,
  ): Promise<Omit<EntreeStructure, 'edition'>>;

  abstract lireCreneaux(
    editionId: number,
  ): Promise<DonneesCreneaux & { jours: EntreeJour[] }>;

  /**
   * Matchs rattachés à un groupe (planning_match_groupes ⨝ TA_MATCHS hors
   * surfaçage) avec le score retenu pour le classement. Vide sans rattachement
   * ou si la table n'existe pas encore.
   */
  abstract lireClassementsGroupes(
    editionId: number,
  ): Promise<DonneesClassementsGroupes>;
}
