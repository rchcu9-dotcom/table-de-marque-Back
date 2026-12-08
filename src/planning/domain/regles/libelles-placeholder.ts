/**
 * Libellés d'attente des places non résolues (spec ux-libelles-placeholders-groupes-statuts, R1) :
 * « 1er Poule A », « 2e Poule B », « Vainqueur Demi-finale 1 », « Perdant Demi-finale 2 ».
 * Le mot « Groupe » n'est plus inséré devant le nom du groupe source.
 */

const nom = (nomGroupe: string) => nomGroupe.trim().replace(/\s+/g, ' ');

/** « 1er Poule A », « 3e Poule B ». */
export function libelleRang(rang: number, nomGroupe: string): string {
  return `${rang}${rang === 1 ? 'er' : 'e'} ${nom(nomGroupe)}`;
}

/** « Vainqueur Demi-finale 1 ». */
export function libelleVainqueur(nomGroupe: string): string {
  return `Vainqueur ${nom(nomGroupe)}`;
}

/** « Perdant Demi-finale 2 ». */
export function libellePerdant(nomGroupe: string): string {
  return `Perdant ${nom(nomGroupe)}`;
}
