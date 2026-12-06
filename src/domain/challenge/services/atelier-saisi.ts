/**
 * Règle unique « un atelier du challenge J1 a-t-il été saisi ? ».
 *
 * Depuis 2027, `ta_joueurs` contient les joueurs AVANT le challenge, avec des
 * performances vides (`TA_JOUEUR_PERFS_VIDES` : temps à 0, tirs à NULL, portes à 0).
 * Une ligne présente ne veut donc plus dire « joueur passé » : non saisi ≠ 0.
 *
 * Toute lecture des performances J1 de `ta_joueurs` doit passer par ce module.
 */

/** Projection des colonnes de performance J1 de `ta_joueurs` (convention TA). */
export type PerfsChallengeTa = {
  /** 'G' = gardien, toute autre valeur = joueur de champ. */
  POSITION: string | null;
  TIME_VITESSE: number | null;
  TIME_SLALOM: number | null;
  TIR1: number | null;
  TIR2: number | null;
  TIR3: number | null;
  GARDIEN_TIME_VITESSE: number | null;
  GARDIEN_TIME_ATELIER: number | null;
};

export type AtelierJ1 =
  | 'vitesse'
  | 'tir'
  | 'glisse'
  | 'gardien_vitesse'
  | 'gardien_arret';

export const ATELIERS_CHAMP: readonly AtelierJ1[] = [
  'vitesse',
  'tir',
  'glisse',
];
export const ATELIERS_GARDIEN: readonly AtelierJ1[] = [
  'gardien_vitesse',
  'gardien_arret',
];

/** Correspondance avec les ids d'Atelier (cf. mysql-atelier.repository.ts). */
export const ATELIER_ID: Record<AtelierJ1, string> = {
  vitesse: 'atelier-vitesse',
  tir: 'atelier-tir',
  glisse: 'atelier-glisse',
  gardien_vitesse: 'atelier-gardien-vitesse',
  gardien_arret: 'atelier-gardien-arret',
};

export function estGardien(row: Pick<PerfsChallengeTa, 'POSITION'>): boolean {
  // Même normalisation que MySqlJoueurRepository.mapPoste (poste 'Gar').
  return (row.POSITION ?? '').trim().toUpperCase() === 'G';
}

export function ateliersDuPoste(
  row: Pick<PerfsChallengeTa, 'POSITION'>,
): readonly AtelierJ1[] {
  return estGardien(row) ? ATELIERS_GARDIEN : ATELIERS_CHAMP;
}

const positif = (v: number | null | undefined): boolean => (v ?? 0) > 0;
const renseigne = (v: number | null | undefined): boolean =>
  v !== null && v !== undefined;

/**
 * Vrai si l'atelier a été saisi pour ce joueur.
 * - vitesse : TIME_VITESSE > 0
 * - glisse : TIME_SLALOM > 0 (NB_PORTES seul ne suffit pas)
 * - tir : au moins un TIRn non NULL (un tir à 0 est un vrai résultat)
 * - gardien_vitesse : GARDIEN_TIME_VITESSE > 0
 * - gardien_arret : GARDIEN_TIME_ATELIER > 0
 * Un atelier hors poste (ex. 'tir' pour un gardien) renvoie false.
 */
export function atelierSaisi(
  row: PerfsChallengeTa,
  atelier: AtelierJ1,
): boolean {
  const gardien = estGardien(row);
  switch (atelier) {
    case 'vitesse':
      return !gardien && positif(row.TIME_VITESSE);
    case 'glisse':
      return !gardien && positif(row.TIME_SLALOM);
    case 'tir':
      return (
        !gardien && [row.TIR1, row.TIR2, row.TIR3].some((v) => renseigne(v))
      );
    case 'gardien_vitesse':
      return gardien && positif(row.GARDIEN_TIME_VITESSE);
    case 'gardien_arret':
      return gardien && positif(row.GARDIEN_TIME_ATELIER);
    default:
      return false;
  }
}

/** Résumé utilisé par les compteurs « X joueurs passés ». */
export function progressionJoueur(row: PerfsChallengeTa): {
  aCommence: boolean;
  estComplet: boolean;
} {
  const ateliers = ateliersDuPoste(row);
  const saisis = ateliers.map((a) => atelierSaisi(row, a));
  return {
    aCommence: saisis.some(Boolean),
    estComplet: saisis.every(Boolean),
  };
}
