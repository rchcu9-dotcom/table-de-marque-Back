import { Match } from '../entities/match.entity';

/**
 * Statut public d'un match selon son état à la table de marque (`match_live.etat`).
 * Quand la ligne `match_live` existe, elle prime sur `TA_MATCHS.ETAT` et sur l'horaire,
 * comme pour le classement (`scoreRetenuPourClassement`).
 *
 * TERMINE (fini, non validé ou rouvert) reste « en cours » : seul VALIDE est acquis.
 */
export function statutDepuisLive(etat: string): Match['status'] {
  switch (etat) {
    case 'EN_COURS':
    case 'EN_PAUSE':
    case 'TERMINE':
      return 'ongoing';
    case 'VALIDE':
      return 'finished';
    default:
      return 'planned';
  }
}
