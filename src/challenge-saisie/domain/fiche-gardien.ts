import {
  ATELIERS_SAISIE_GARDIEN,
  type AtelierSaisieGardien,
  type NatureSaisie,
} from './atelier-saisie';

export type StatutAtelier = 'A_PASSER' | 'SAISI' | 'ABSENT';

export type EtatAtelier = {
  statut: StatutAtelier;
  tempsMs: number | null;
  saisieId: number | null;
};

export type StatutFicheGardien =
  | 'A_PASSER'
  | 'UN_SUR_DEUX'
  | 'COMPLET'
  | 'ABSENT';

export type FicheGardien = {
  taJoueurId: number;
  numero: number;
  prenom: string;
  nom: string;
  ateliers: Record<AtelierSaisieGardien, EtatAtelier>;
  /** Vrai si au moins un atelier est ABSENT et aucun n'est à passer. */
  absent: boolean;
  statut: StatutFicheGardien;
};

/** Dernière ligne de trace non annulée d'un (joueur, atelier). */
export type DerniereSaisie = { nature: NatureSaisie; saisieId: number };

/**
 * État d'un atelier :
 * - temps retenu dans `ta_joueurs` > 0 → SAISI (fait foi, y compris pour les
 *   saisies legacy sans trace) ;
 * - sinon, dernière trace ABSENT → ABSENT ;
 * - sinon → A_PASSER.
 */
export function etatAtelier(
  tempsRetenuMs: number | null | undefined,
  derniere: DerniereSaisie | undefined,
): EtatAtelier {
  const temps = tempsRetenuMs ?? 0;
  if (temps > 0) {
    return {
      statut: 'SAISI',
      tempsMs: temps,
      saisieId: derniere?.nature === 'RESULTAT' ? derniere.saisieId : null,
    };
  }
  if (derniere?.nature === 'ABSENT') {
    return { statut: 'ABSENT', tempsMs: null, saisieId: derniere.saisieId };
  }
  return { statut: 'A_PASSER', tempsMs: null, saisieId: null };
}

export function statutFicheGardien(
  ateliers: Record<AtelierSaisieGardien, EtatAtelier>,
): StatutFicheGardien {
  const statuts = ATELIERS_SAISIE_GARDIEN.map((a) => ateliers[a].statut);
  const saisis = statuts.filter((s) => s === 'SAISI').length;
  const aPasser = statuts.filter((s) => s === 'A_PASSER').length;
  if (saisis === statuts.length) return 'COMPLET';
  if (aPasser === 0) return 'ABSENT';
  if (saisis > 0) return 'UN_SUR_DEUX';
  return 'A_PASSER';
}

export function construireFicheGardien(params: {
  taJoueurId: number;
  numero: number;
  prenom: string;
  nom: string;
  tempsRetenus: Record<AtelierSaisieGardien, number | null>;
  dernieres: Partial<Record<AtelierSaisieGardien, DerniereSaisie>>;
}): FicheGardien {
  const ateliers = Object.fromEntries(
    ATELIERS_SAISIE_GARDIEN.map((a) => [
      a,
      etatAtelier(params.tempsRetenus[a], params.dernieres[a]),
    ]),
  ) as Record<AtelierSaisieGardien, EtatAtelier>;
  const statut = statutFicheGardien(ateliers);
  return {
    taJoueurId: params.taJoueurId,
    numero: params.numero,
    prenom: params.prenom,
    nom: params.nom,
    ateliers,
    absent: statut === 'ABSENT',
    statut,
  };
}

/** Une fiche est passée si ses 2 ateliers sont saisis, ou les manquants ABSENT. */
export function fichePassee(fiche: Pick<FicheGardien, 'statut'>): boolean {
  return fiche.statut === 'COMPLET' || fiche.statut === 'ABSENT';
}

export function gardiensPassageComplet(
  fiches: Pick<FicheGardien, 'statut'>[],
): boolean {
  return fiches.every(fichePassee);
}

/** Ateliers à marquer ABSENT (ou PRESENT) : ceux qui ne sont pas saisis. */
export function ateliersNonSaisis(
  fiche: Pick<FicheGardien, 'ateliers'>,
): AtelierSaisieGardien[] {
  return ATELIERS_SAISIE_GARDIEN.filter(
    (a) => fiche.ateliers[a].statut !== 'SAISI',
  );
}

export function trierParNumero<T extends { numero: number; nom: string }>(
  fiches: T[],
): T[] {
  return [...fiches].sort(
    (a, b) => a.numero - b.numero || a.nom.localeCompare(b.nom, 'fr'),
  );
}
