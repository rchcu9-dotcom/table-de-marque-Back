import {
  ATELIERS_SAISIE_CHAMP,
  type AtelierSaisieChamp,
} from './atelier-saisie';
import type { FicheJoueur } from './fiche-joueur';

/**
 * Ordre de passage d'un atelier de champ (spec §1.2, critère 1) : par numéro
 * de maillot croissant (puis nom). Le joueur en piste est le premier « à
 * passer » ; un absent est sauté ; « Le faire passer » le remet à sa place.
 */
export type FileAtelier = {
  ordre: number[];
  enPiste: number | null;
  suivant: number | null;
  restants: number;
  absents: number[];
};

export function trierJoueurs<T extends { numero: number; nom: string }>(
  fiches: T[],
): T[] {
  return [...fiches].sort(
    (a, b) => a.numero - b.numero || a.nom.localeCompare(b.nom, 'fr'),
  );
}

export function fileAtelier(
  fiches: FicheJoueur[],
  atelier: AtelierSaisieChamp,
): FileAtelier {
  const tries = trierJoueurs(fiches);
  const aPasser = tries.filter((f) => f[atelier].statut === 'A_PASSER');
  return {
    ordre: tries.map((f) => f.taJoueurId),
    enPiste: aPasser[0]?.taJoueurId ?? null,
    suivant: aPasser[1]?.taJoueurId ?? null,
    restants: aPasser.length,
    absents: tries
      .filter((f) => f[atelier].statut === 'ABSENT')
      .map((f) => f.taJoueurId),
  };
}

export function filesAteliers(
  fiches: FicheJoueur[],
): Record<AtelierSaisieChamp, FileAtelier> {
  return Object.fromEntries(
    ATELIERS_SAISIE_CHAMP.map((a) => [a, fileAtelier(fiches, a)]),
  ) as Record<AtelierSaisieChamp, FileAtelier>;
}

/** Premier atelier qui a encore des joueurs à passer, dans l'ordre imposé. */
export function atelierCourantSuggere(
  files: Record<AtelierSaisieChamp, FileAtelier>,
): AtelierSaisieChamp | null {
  return ATELIERS_SAISIE_CHAMP.find((a) => files[a].restants > 0) ?? null;
}
