export const TYPES_APPEL = ['VESTIAIRE', 'CHALLENGE_J1'] as const;
export type TypeAppel = (typeof TYPES_APPEL)[number];

/** Annonces envoyées sans clic d'opérateur. */
export const TYPES_ANNONCE = ['REPAS', 'BUT'] as const;
export type TypeAnnonce = (typeof TYPES_ANNONCE)[number];

export type TypeEnvoi = TypeAppel | TypeAnnonce;

/** File d'envoi : les annonces ne retardent jamais un appel. */
export type Voie = 'APPELS' | 'ANNONCES';
export const TYPES_PAR_VOIE: Record<Voie, readonly TypeEnvoi[]> = {
  APPELS: TYPES_APPEL,
  ANNONCES: TYPES_ANNONCE,
};

export const LANGUES = ['fr', 'en'] as const;
export type Langue = (typeof LANGUES)[number];

/** Activité d'un appel au challenge : il n'y en a qu'un par équipe (0 et non NULL, pour la clé unique). */
export const ACTIVITE_CHALLENGE = 0;

export type Appel = {
  type: TypeAppel;
  /** NUM_MATCH pour le vestiaire, ACTIVITE_CHALLENGE pour le challenge. */
  activite: number;
  taEquipeId: number;
  appelAt: Date;
};

/** Annonce destinée aux abonnés d'une ou de deux équipes. */
export type Annonce = {
  type: TypeAnnonce;
  /** Identifiant du créneau pour un repas, du but pour un but. */
  activite: number;
  taEquipeIds: number[];
  /** Début de la validité. Pour un repas : l'heure d'envoi prévue. */
  appelAt: Date;
};

type ContexteBase = {
  editionId: number;
  activite: number;
  taEquipeId: number;
  /** Équipe suivie par l'appareil. */
  equipeNom: string;
};

export type ContexteVestiaire = ContexteBase & {
  type: 'VESTIAIRE';
  /** heure : « 14:30 », heure de Paris. adversaire : null s'il n'est pas encore connu. */
  match?: { heure: string; adversaire: string | null };
};
export type ContexteChallenge = ContexteBase & { type: 'CHALLENGE_J1' };
/** heure : « 12:00 », heure de Paris. */
export type ContexteRepas = ContexteBase & { type: 'REPAS'; heure: string };
export type ContexteBut = ContexteBase & {
  type: 'BUT';
  numMatch: number;
  adversaire: string;
  pourEquipeSuivie: boolean;
  /** Équipes et score dans l'ordre du match. */
  equipe1: string;
  score1: number;
  score2: number;
  equipe2: string;
  /** Un but plus récent existe dans ce match. */
  depasse: boolean;
};

export type ContexteAppel =
  | ContexteVestiaire
  | ContexteChallenge
  | ContexteRepas
  | ContexteBut;

export type MessagePush = {
  version: 1;
  titre: string;
  texte: string;
  url: string;
  tag: string;
};

export type AbonnementPush = {
  empreinte: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  taEquipeId: number;
  langue: Langue;
};

export type StatutEnvoiPush =
  | 'EN_ATTENTE'
  | 'EN_COURS'
  | 'ENVOYE'
  | 'ANNULE'
  | 'ECHEC';

export type EnvoiPush = {
  id: number;
  empreinte: string;
  editionId: number;
  taEquipeId: number;
  type: TypeEnvoi;
  activite: number;
  appelAt: Date;
  /** Essai en cours compris : 1 pour le premier. */
  tentatives: number;
};
