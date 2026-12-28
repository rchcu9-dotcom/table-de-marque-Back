export const TYPES_APPEL = ['VESTIAIRE', 'CHALLENGE_J1'] as const;
export type TypeAppel = (typeof TYPES_APPEL)[number];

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

export type ContexteAppel = {
  type: TypeAppel;
  editionId: number;
  activite: number;
  taEquipeId: number;
  equipeNom: string;
  /** heure : « 14:30 », heure de Paris. adversaire : null s'il n'est pas encore connu. */
  match?: { heure: string; adversaire: string | null };
};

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
  type: TypeAppel;
  activite: number;
  appelAt: Date;
};
