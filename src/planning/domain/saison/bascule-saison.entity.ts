/**
 * Bascule de saison des tables TA_* (architecture B5, B12). Une ligne par
 * tentative ; elle sert aussi de journal (jamais supprimée).
 *
 * Cycle : DUMP_OK → PURGEE → EQUIPES_SYNCHRONISEES → TERMINEE,
 * ou DUMP_OK → ABANDONNEE (abandon possible uniquement avant la purge ;
 * une restauration par script peut aussi marquer ABANDONNEE après coup).
 */
export type StatutBascule =
  | 'DUMP_OK'
  | 'PURGEE'
  | 'EQUIPES_SYNCHRONISEES'
  | 'TERMINEE'
  | 'ABANDONNEE';

export const ORDRE_BASCULE: readonly StatutBascule[] = [
  'DUMP_OK',
  'PURGEE',
  'EQUIPES_SYNCHRONISEES',
  'TERMINEE',
];

const TRANSITIONS: Record<StatutBascule, readonly StatutBascule[]> = {
  DUMP_OK: ['PURGEE', 'ABANDONNEE'],
  PURGEE: ['EQUIPES_SYNCHRONISEES'],
  // La synchronisation est rejouable tant que la confirmation n'est pas faite.
  EQUIPES_SYNCHRONISEES: ['EQUIPES_SYNCHRONISEES', 'TERMINEE'],
  TERMINEE: [],
  ABANDONNEE: [],
};

export function estTransitionBasculeAutorisee(
  de: StatutBascule,
  vers: StatutBascule,
): boolean {
  return TRANSITIONS[de].includes(vers);
}

export function estEnCours(statut: StatutBascule): boolean {
  return statut !== 'TERMINEE' && statut !== 'ABANDONNEE';
}

export type VolumesEquipes = {
  creees: number;
  liees: number;
  misesAJour: number;
  supprimees: number;
  equipes: {
    cle: string;
    taEquipeId: number;
    nom: string;
    action: 'CREEE' | 'LIEE' | 'MISE_A_JOUR';
  }[];
  /** Synchronisation des ta_joueurs (spec cloture-1, J9) ; absent des journaux antérieurs. */
  joueurs?: VolumesJoueurs;
};

export type VolumesJoueurs = {
  crees: number;
  misAJour: number;
  supprimes: number;
  conservesAvecPerformances: number;
  postesInconnus: number;
  /** Lignes ta_joueurs des équipes synchronisées après la passe. */
  total: number;
};

export class BasculeSaison {
  constructor(
    public readonly id: number,
    public readonly editionId: number,
    public readonly editionSortanteId: number | null,
    public readonly statut: StatutBascule,
    public readonly utilisateurId: number | null,
    public readonly auteurEmail: string | null,
    public readonly dump: {
      id: number;
      nomFichier: string;
      tailleOctets: number;
      sha256: string;
    } | null,
    public readonly volumesPurges: Record<string, number> | null,
    public readonly volumesEquipes: VolumesEquipes | null,
    public readonly nbSlotsResolus: number | null,
    public readonly nbMatchsCrees: number | null,
    public readonly confirmationId: number | null,
    public readonly dumpAt: Date,
    public readonly purgeAt: Date | null,
    public readonly synchroAt: Date | null,
    public readonly termineeAt: Date | null,
    public readonly abandonneeAt: Date | null,
  ) {}
}
