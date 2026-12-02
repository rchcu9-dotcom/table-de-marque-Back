import { BasculeSaison } from '../../../domain/saison/bascule-saison.entity';

/** Étape d'édition à laquelle la bascule manuelle est proposée (B4). */
export const ETAPE_BASCULE = 'CLOTUREE';

export type PreconditionBascule =
  | { possible: true }
  | {
      possible: false;
      code: string;
      raison: string;
      details?: Record<string, unknown>;
    };

/**
 * Peut-on démarrer (ou reprendre) une bascule vers `editionId` ? (B4, B5), pur.
 * - une bascule non terminée d'une autre édition bloque tout ;
 * - une bascule déjà en cours pour cette édition se reprend, quelle que soit l'étape d'édition ;
 * - sinon : édition à l'étape CLOTUREE, édition active, et pas déjà propriétaire des TA_*.
 */
export function evaluerBascule(input: {
  editionId: number;
  etapeEdition: string;
  editionActiveId: number | null;
  enCours: BasculeSaison | null;
  editionProprietaireId: number | null;
}): PreconditionBascule {
  const {
    editionId,
    etapeEdition,
    editionActiveId,
    enCours,
    editionProprietaireId,
  } = input;
  if (enCours && enCours.editionId !== editionId) {
    return {
      possible: false,
      code: 'BASCULE_EN_COURS_AUTRE_EDITION',
      raison: `Une bascule de saison est déjà en cours pour l'édition n° ${enCours.editionId} : terminez-la ou abandonnez-la d'abord.`,
      details: { basculeId: enCours.id, editionId: enCours.editionId },
    };
  }
  if (enCours) return { possible: true };
  if (etapeEdition !== ETAPE_BASCULE) {
    return {
      possible: false,
      code: 'BASCULE_ETAPE_INVALIDE',
      raison: `La bascule de saison se fait quand les inscriptions de l'édition sont clôturées (étape ${ETAPE_BASCULE}) ; étape actuelle : ${etapeEdition}.`,
      details: { etapeEdition },
    };
  }
  if (editionActiveId !== editionId) {
    return {
      possible: false,
      code: 'BASCULE_ETAPE_INVALIDE',
      raison: `Seule l'édition active (n° ${editionActiveId ?? '—'}) peut prendre la main sur les tables du tournoi.`,
      details: { editionActiveId },
    };
  }
  if (editionProprietaireId === editionId) {
    return {
      possible: false,
      code: 'BASCULE_DEJA_FAITE',
      raison:
        'Les tables du tournoi appartiennent déjà à cette édition. Pour reprendre les équipes après un changement de poule, utilisez « Resynchroniser les équipes ».',
      details: { editionProprietaireId },
    };
  }
  return { possible: true };
}
