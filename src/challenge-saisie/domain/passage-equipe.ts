import { gardiensPassageComplet, type FicheGardien } from './fiche-gardien';

/**
 * « Terminer le passage » d'une équipe (feature 1) n'est possible que si chaque
 * gardien a ses 2 temps ou est marqué absent (feature 2, critère 2).
 *
 * `joueursChampPasses` : règle des joueurs de champ, fournie par la feature 1
 * (chaque joueur a ses 3 ateliers ou est absent). Absente tant que la feature 1
 * n'est pas livrée : seule la règle gardiens s'applique.
 */
export function passageTerminable(params: {
  gardiens: Pick<FicheGardien, 'statut'>[];
  joueursChampPasses?: boolean;
}): boolean {
  return (
    (params.joueursChampPasses ?? true) &&
    gardiensPassageComplet(params.gardiens)
  );
}
