import type {
  ActionV1,
  LigneEvenement,
  Precision,
  ScoreEvenement,
} from '../domain/evenement-match';

/**
 * Contrat public v1 (doc/features/evenements-match.md). Ajouter un champ ou un type reste
 * en v1 ; renommer, retirer ou changer un sens impose une v2.
 */
export type EvenementV1 = {
  id: number;
  version: 1;
  type: string;
  numMatch: number;
  survenuAt: string;
  precision: Precision;
  enregistreAt: string;
  tempsJeuSecondes: number | null;
  score: ScoreEvenement;
  action: ActionV1 | null;
};

/** Seule sérialisation d'un événement : l'API et le webhook renvoient le même objet. */
export function versEvenementV1(ligne: LigneEvenement): EvenementV1 {
  return {
    id: ligne.id,
    version: 1,
    type: ligne.type,
    numMatch: ligne.numMatch,
    survenuAt: ligne.survenuAt.toISOString(),
    precision: ligne.precisionHeure as Precision,
    enregistreAt: ligne.enregistreAt.toISOString(),
    tempsJeuSecondes: ligne.tempsJeuSecondes,
    score: { equipe1: ligne.score1, equipe2: ligne.score2 },
    action: ligne.actionJson
      ? (JSON.parse(ligne.actionJson) as ActionV1)
      : null,
  };
}
