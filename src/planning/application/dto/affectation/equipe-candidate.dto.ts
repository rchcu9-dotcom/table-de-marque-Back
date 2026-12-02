/** Équipe proposable au tirage des poules (référentiel + inscriptions de l'édition). */
export type EquipeCandidateDto = {
  equipeRefId: number;
  nom: string;
  nomComplet: string | null;
  logoUrl: string | null;
  groupeRegional: string | null;
  /** Statut de l'inscription à l'édition, null = non inscrite (ex. club organisateur). */
  statutInscription: string | null;
  /** Retenue pour la simulation : statut retenu OU placée à la main. */
  retenue: boolean;
  /** Ligne ta_equipes liée (sinon slot placeholder à la confirmation). */
  taEquipeId: number | null;
  /** Place actuelle en Phase 1, null si non placée. */
  placeId: number | null;
};

/** Proposition d'équilibrage (non persistée). */
export type PropositionAffectationDto = {
  graine: number;
  affectations: {
    placeId: number;
    groupeId: number;
    equipeRefId: number | null;
    equipeLibelle: string | null;
    nom: string;
  }[];
  repartitionRegionale: Record<string, Record<number, number>>;
  tetesDeSerie: { equipeRefId: number; groupeId: number }[];
  nonPlacees: { equipeRefId: number; nom: string }[];
  avertissements: string[];
};
