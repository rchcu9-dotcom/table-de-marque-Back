import { FormatPhaseFinale } from '../enums/format-phase-finale.enum';

export type MatriceDelaiMinActivite = Record<string, Record<string, number>>;

export type ReglesTieBreak = string[];

export class ParametresSportifs {
  constructor(
    public readonly editionId: number,
    public readonly dureeSurfacageMin: number,
    public readonly dureeMatchPouleMin: number,
    public readonly dureeMatchFinalMin: number,
    public readonly dureeInterMatchMin: number | null,
    public readonly delaiMinActivite: MatriceDelaiMinActivite | null,
    public readonly nbPatinoires: number | null,
    public readonly nbPoules: number | null,
    public readonly nbEquipesParPoule: number | null,
    public readonly nbEquipesQualifieesParPoule: number | null,
    public readonly formatPhaseFinale: FormatPhaseFinale | null,
    public readonly reglesTieBreak: ReglesTieBreak | null,
    public readonly nbPlacesMax: number,
    /**
     * Durée par défaut de chaque type de pénalité actif pour l'édition, en secondes
     * (réglage de l'édition, sinon défaut du type). Spec tdm-saisie-ergonomique-et-controles §2.3.
     */
    public readonly dureesPenaliteSecondes: Record<string, number> = {},
    /**
     * Ordonnancement sur la patinoire (spec planning-ordonnancement-patinoire-
     * et-surfacage, O13) : surfaçage après chaque bloc de N matchs (null = 1,
     * comportement historique), surfaçage forcé avant la finale, et délai de
     * clôture des classements de poule (null = 0).
     */
    public readonly surfacageTousLesNMatchs: number | null = null,
    public readonly surfacageAvantFinale: boolean = false,
    public readonly delaiClotureClassementMin: number | null = null,
  ) {}
}

export const DEFAULT_TIE_BREAK: ReglesTieBreak = [
  'points',
  'difference_buts',
  'buts_marques',
  'confrontation_directe',
];
