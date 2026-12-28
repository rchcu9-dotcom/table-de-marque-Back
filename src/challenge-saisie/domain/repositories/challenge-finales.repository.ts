import type {
  Arrivee,
  CandidatJ1,
  DisciplineFinale,
  Qualifie,
  RefCourse,
  ResultatCourse,
  TourFinale,
} from '@/domain/challenge/services/finales-vitesse';

export const CHALLENGE_FINALES_REPOSITORY = Symbol(
  'CHALLENGE_FINALES_REPOSITORY',
);

export type ArriveeAEnregistrer = Arrivee & {
  couloir: number;
  taEquipeId: number;
};

/** Course déjà enregistrée par une autre tablette (violation de clé primaire). */
export class CourseDejaEnregistreeError extends Error {
  constructor() {
    super('Course déjà enregistrée.');
  }
}

/** Finales du J2 : tirage figé et arrivées (tables challenge_finales_*, Arch A3). */
export abstract class ChallengeFinalesRepository {
  /** Vrai si les 2 tables existent (migration 20261228000000). */
  abstract finalesDisponibles(): Promise<boolean>;

  /** Joueurs de champ (défaut) ou gardiens dont la vitesse J1 est saisie. */
  abstract lireCandidatsJ1(
    discipline?: DisciplineFinale,
  ): Promise<CandidatJ1[]>;

  /** Équipes attendues (noms, équipes incomplètes) ; gardiens : celles qui en ont un. */
  abstract lireEquipes(
    discipline?: DisciplineFinale,
  ): Promise<{ taEquipeId: number; nom: string }[]>;

  /** Tirage figé, trié par rang J1 ; figeLe null et [] s'il n'existe pas. */
  abstract lireTirage(
    editionId: number,
    discipline: DisciplineFinale,
  ): Promise<{ qualifies: Qualifie[]; figeLe: Date | null }>;

  abstract lireResultats(
    editionId: number,
    discipline: DisciplineFinale,
  ): Promise<ResultatCourse[]>;

  /**
   * Une transaction : tirage (si fourni) + arrivées + trace RESULTAT par coureur.
   * @throws CourseDejaEnregistreeError si la course a déjà des arrivées.
   */
  abstract validerCourse(cmd: {
    editionId: number;
    discipline: DisciplineFinale;
    tour: TourFinale;
    numero: number;
    arrivees: ArriveeAEnregistrer[];
    tirageAFiger: Qualifie[] | null;
    saisiPar: number;
  }): Promise<void>;

  /**
   * Une transaction : trace ANNULATION par arrivée effacée, suppression des
   * arrivées des courses données, puis du tirage s'il ne reste aucune arrivée.
   */
  abstract rouvrirCourses(cmd: {
    editionId: number;
    discipline: DisciplineFinale;
    courses: RefCourse[];
    cause: RefCourse;
    saisiPar: number;
  }): Promise<void>;
}
