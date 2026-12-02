import { PlageEdition } from './plage-edition';

/**
 * Diagnostic du garde-fou de confirmation (architecture B1–B3), pur.
 *
 * Refus, dans l'ordre :
 *  1. SAISON_TA_SANS_JOURS : l'édition n'a pas de jours de compétition (pas de plage) ;
 *  2. SAISON_TA_AUTRE_EDITION : la dernière bascule terminée a donné la main à une autre édition ;
 *  3. SAISON_TA_MATCHS_HORS_SAISON : TA_MATCHS contient des matchs hors de la plage de l'édition.
 * Sans bascule (régime legacy), seule la règle 3 s'applique.
 */
export type CodeRefusSaison =
  | 'SAISON_TA_SANS_JOURS'
  | 'SAISON_TA_MATCHS_HORS_SAISON'
  | 'SAISON_TA_AUTRE_EDITION';

export type StatsMatchsTa = {
  total: number;
  horsPlage: number;
  /** `YYYY-MM-DD HH:MM:SS` du premier / dernier match hors plage, null sinon. */
  premiere: string | null;
  derniere: string | null;
};

export type RefusSaison = {
  code: CodeRefusSaison;
  message: string;
  details: Record<string, unknown>;
};

export type DiagnosticSaisonTa = {
  editionId: number;
  plage: PlageEdition | null;
  /** B1 : édition de la dernière bascule TERMINEE, null en régime legacy. */
  editionProprietaireId: number | null;
  statsMatchs: StatsMatchsTa | null;
  confirmationAutorisee: boolean;
  refus: RefusSaison | null;
};

export const LIEN_ASSISTANT_SAISON = '/admin/nouvelle-saison';

export function diagnostiquer(input: {
  editionId: number;
  plage: PlageEdition | null;
  editionProprietaireId: number | null;
  statsMatchs: StatsMatchsTa | null;
}): DiagnosticSaisonTa {
  const { editionId, plage, editionProprietaireId, statsMatchs } = input;
  const base = { editionId, plage, editionProprietaireId, statsMatchs };

  if (!plage) {
    return {
      ...base,
      confirmationAutorisee: false,
      refus: {
        code: 'SAISON_TA_SANS_JOURS',
        message:
          "Définissez d'abord les jours de compétition de l'édition : sans eux, impossible de vérifier que TA_MATCHS ne contient pas une autre saison.",
        details: {},
      },
    };
  }

  if (editionProprietaireId != null && editionProprietaireId !== editionId) {
    return {
      ...base,
      confirmationAutorisee: false,
      refus: {
        code: 'SAISON_TA_AUTRE_EDITION',
        message: `Les tables du tournoi appartiennent à une autre édition (n° ${editionProprietaireId}). Lancez « Préparer la nouvelle saison » pour basculer vers cette édition avant de confirmer le planning.`,
        details: { editionProprietaireId },
      },
    };
  }

  if (statsMatchs && statsMatchs.horsPlage > 0) {
    return {
      ...base,
      confirmationAutorisee: false,
      refus: {
        code: 'SAISON_TA_MATCHS_HORS_SAISON',
        message: `TA_MATCHS contient ${statsMatchs.horsPlage} match(s) d'une autre saison (du ${statsMatchs.premiere} au ${statsMatchs.derniere}). Confirmer maintenant mélangerait les deux saisons sur le site : lancez d'abord « Préparer la nouvelle saison ».`,
        details: {
          nbMatchsHorsSaison: statsMatchs.horsPlage,
          premiereDate: statsMatchs.premiere,
          derniereDate: statsMatchs.derniere,
        },
      },
    };
  }

  return { ...base, confirmationAutorisee: true, refus: null };
}
