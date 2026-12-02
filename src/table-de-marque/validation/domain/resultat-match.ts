/**
 * Validation du résultat d'un match et son impact (spec tdm-validation-resultat-et-impact,
 * architecture : .track.md A4). Types purs, sans dépendance Nest.
 */

export type VariationRang = 'monte' | 'descend' | 'stable' | 'nouveau';

export type LigneClassementImpact = {
  equipeNom: string;
  rangAvant: number | null;
  rangApres: number;
  joues: number;
  points: number;
  diff: number;
  variation: VariationRang;
};

export type PlaceImpact = {
  slotId: number;
  numMatch: number;
  cote: 1 | 2;
  libellePlaceholder: string;
  /** null : encore en attente. */
  equipeNom: string | null;
  /** Ambiguïté (égalité non départagée…) ou motif de conservation. */
  raison?: string;
};

export type ImpactResultat = {
  numMatch: number;
  /** null : match hors poule (bracket, finale). */
  pouleCode: string | null;
  /** [] hors poule. */
  classement: LigneClassementImpact[];
  /** Places résolues PAR cette validation. */
  placesAttribuees: PlaceImpact[];
  /** Places dépendantes restées non résolues (raison si ambiguë). */
  placesEnAttente: PlaceImpact[];
  /** Échec du resolver après commit : la validation est conservée (rejouable via revalidate). */
  erreurResolution: string | null;
};

export type MatchLiveVue = {
  numMatch: number;
  etat: string;
  tempsEcouleSecondes: number;
  chronoEnCours: boolean;
  chronoDerniereMajAt: Date | null;
  score1Cache: number;
  score2Cache: number;
  createdAt: Date;
  updatedAt: Date;
  validation: {
    initiales: string;
    valideAt: Date;
    vainqueurTabEquipeId: number | null;
  } | null;
};

export type ValiderResultatReponse = {
  matchLive: MatchLiveVue;
  impact: ImpactResultat;
};

export type RouvrirResultatReponse = {
  matchLive: MatchLiveVue;
  /** Places dé-résolues (remises en attente). */
  placesRetirees: PlaceImpact[];
  /** Places dépendantes résolues MANUELLEMENT par un organisateur : conservées. */
  placesConservees: PlaceImpact[];
};

export type MatchBloquant = { numMatch: number; etat: string };

export type AuditVue = {
  action: 'VALIDER' | 'ROUVRIR';
  initiales: string | null;
  motif: string | null;
  score1: number;
  score2: number;
  vainqueurTabEquipeId: number | null;
  createdAt: Date;
};

/** Initiales de l'arbitre : 2 à 4 lettres (accents admis), normalisées en majuscules. */
export const INITIALES_REGEX = /^[A-Za-zÀ-ÖØ-öø-ÿ]{2,4}$/;

export function normaliserInitiales(s: string): string {
  return s.trim().toUpperCase();
}

export function initialesValides(s: string): boolean {
  return INITIALES_REGEX.test(s.trim());
}

/** Motif de réouverture : 5 caractères au moins (après trim), 500 au plus. */
export const MOTIF_MIN = 5;
export const MOTIF_MAX = 500;

export function variation(
  rangAvant: number | null,
  rangApres: number,
): VariationRang {
  if (rangAvant === null) return 'nouveau';
  if (rangApres < rangAvant) return 'monte';
  if (rangApres > rangAvant) return 'descend';
  return 'stable';
}

/** États d'un match dépendant qui interdisent la réouverture (« EN_COURS ou au-delà »). */
export const ETATS_BLOQUANT_REOUVERTURE: ReadonlySet<string> = new Set([
  'EN_COURS',
  'EN_PAUSE',
  'TERMINE',
  'VALIDE',
]);
