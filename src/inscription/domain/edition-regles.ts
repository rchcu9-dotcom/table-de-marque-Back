import type { EditionEtape } from './enums/edition-etape.enum';

/**
 * Étapes auxquelles chaque famille de réglages d'une édition reste modifiable
 * (docs/specs/garder-la-formule-sportive-modifiable-jusquau-lancement-du-t.md).
 * Les paramètres d'inscription sont la base sur laquelle les équipes candidatent :
 * figés dès l'ouverture. La formule sportive reste ajustable jusqu'au lancement,
 * sauf une fois le planning publié (docs/specs/cloture-2-checklist-publication-planning.md, G3).
 * Tableaux littéraux sur une ligne : le test miroir du front les relit par regex.
 */
// prettier-ignore
export const ETAPES_PARAMETRES_INSCRIPTION_MODIFIABLES: readonly EditionEtape[] = ['CREEE', 'CREATION_NOUVEAU_TOURNOI'];
// prettier-ignore
export const ETAPES_FORMULE_SPORTIVE_MODIFIABLE: readonly EditionEtape[] = ['CREEE', 'CREATION_NOUVEAU_TOURNOI', 'INSCRIPTIONS_OUVERTES', 'CLOTUREE'];

export function parametresInscriptionModifiables(etape: EditionEtape): boolean {
  return ETAPES_PARAMETRES_INSCRIPTION_MODIFIABLES.includes(etape);
}

/** G3 : figée au lancement, et en CLOTUREE dès que le planning est publié. */
export function formuleSportiveModifiable(
  etape: EditionEtape,
  affichagePlanningPublic: boolean,
): boolean {
  if (!ETAPES_FORMULE_SPORTIVE_MODIFIABLE.includes(etape)) return false;
  return !(etape === 'CLOTUREE' && affichagePlanningPublic);
}

/** G2 : « Rouvrir les inscriptions » est refusé tant que le planning est publié. */
export function reouvertureBloqueeParPublication(
  depart: EditionEtape,
  cible: EditionEtape,
  publie: boolean,
): boolean {
  return depart === 'CLOTUREE' && cible === 'INSCRIPTIONS_OUVERTES' && publie;
}

export const MESSAGE_INSCRIPTION_FIGEE =
  "Les paramètres d'inscription ne sont plus modifiables une fois les inscriptions ouvertes. Revenez en Préparation depuis l'accueil admin pour les changer.";
export const MESSAGE_FORMULE_FIGEE =
  "La formule sportive n'est plus modifiable une fois le planning publié ou le tournoi lancé.";
export const MESSAGE_RETOUR_AVEC_CANDIDATURES =
  'Des équipes ont déjà candidaté sur ces paramètres : ils ne peuvent plus être modifiés.';
export const MESSAGE_PLANNING_PUBLIE = "Dépubliez d'abord le planning.";
export const MESSAGE_PLANNING_NON_PUBLIE = "Publiez d'abord le planning.";
