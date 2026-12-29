/**
 * Port utilisé par la table de marque pour signaler un but ajouté, une fois celui-ci
 * enregistré. Retour immédiat, ne lève jamais, comme NotifierAppel (ADR-010).
 */
export abstract class NotifierBut {
  abstract signaler(but: ButAjoute): void;
}

export type ButAjoute = { butId: number; numMatch: number; ajouteAt: Date };
