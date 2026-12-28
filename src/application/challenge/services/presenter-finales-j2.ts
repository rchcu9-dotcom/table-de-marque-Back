import type { EtatFinalesVitesse } from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import {
  FINALES_JOUEURS,
  FinalesImpossiblesError,
  LIBELLE_TOUR,
  cleCourse,
  composerQuarts,
  construireTableau,
  horairesPhases,
  qualifierJ1,
  type CourseFinale,
  type CreneauChallengeJour,
  type DefinitionFinales,
  type Qualifie,
  type StatutCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import type { Match } from '@/domain/match/entities/match.entity';
import { normalizeTournamentDateTimeIso } from '@/application/shared/tournament-time.utils';
import { parisDateKey } from '@/infrastructure/persistence/mysql/date-paris.utils';

/**
 * Présentation publique des finales du J2, commune aux joueurs
 * (/challenge/vitesse/j2) et aux gardiens (/challenge/gardien/j2).
 */

export type SlotId = string;
export type SlotStatus = 'qualified' | 'finalist' | 'winner';
export type PhaseStatus = 'planned' | 'ongoing' | 'finished';

export type SlotPlayer = {
  id: string;
  name: string;
  teamId: string;
  teamName?: string | null;
  status?: SlotStatus;
  /** Format J2_2027 seulement. */
  place?: number | null;
  abandon?: boolean;
  rangJ1?: number;
  tempsJ1Ms?: number;
};

export type QualifieVitesse = {
  id: string;
  name: string;
  teamId: string;
  teamName: string | null;
  rangJ1: number;
  tempsJ1Ms: number;
  quart: number;
};

export type Phase = {
  label: string;
  scheduledAt: string | null;
  status: PhaseStatus;
  visible: boolean;
  homeVisible: boolean;
};

export type FinalesJ2Response = {
  format: 'J2_2027';
  slots: Record<SlotId, SlotPlayer[]>;
  winnerId: string | null;
  /** Seulement les tours de la discipline (pas de QF pour les gardiens). */
  phases: Partial<Record<TourFinale, Phase>>;
  courses: Record<SlotId, { statut: StatutCourse }>;
  fige: boolean;
  qualifies: QualifieVitesse[];
};

const PHASE_DURATION_MS = 20 * 60 * 1000;
const DUREE_3V3_MS = 30 * 60 * 1000;

export type Horaires = Record<TourFinale, Date | null>;

export function parseSlot(value: string, regex: RegExp): string | null {
  const match = value.match(regex);
  return match ? match[0] : null;
}

/** Règle héritée : la phase se ferme 20 min après son début. Sans horaire, elle reste à venir. */
export function statutPhaseHeritee(params: {
  hasPlayers: boolean;
  observedFinished: boolean;
  nowMs: number;
  debut: Date | null;
}): PhaseStatus {
  const { hasPlayers, observedFinished, nowMs, debut } = params;
  if (observedFinished) return 'finished';
  if (!hasPlayers || !debut || nowMs < debut.getTime()) return 'planned';
  return nowMs < debut.getTime() + PHASE_DURATION_MS ? 'ongoing' : 'finished';
}

/** Les finales vitesse sont montrées à l'accueil une fois le dernier 3v3 joué. */
export function finalesVisiblesAccueil(
  matches: Match[],
  nowMs: number,
): boolean {
  const debuts = matches
    .filter((m) => m.competitionType === '3v3')
    .map((m) => new Date(m.date).getTime());
  return debuts.length > 0 && nowMs >= Math.max(...debuts) + DUREE_3V3_MS;
}

export function horairesDuJour(
  creneaux: CreneauChallengeJour[],
  dateKey: string | null,
  def: DefinitionFinales = FINALES_JOUEURS,
): Horaires {
  return horairesPhases(
    creneaux.filter((c) => parisDateKey(c.debut) === dateKey),
    def,
  );
}

/** Finales du J2 vues du public (format J2_2027), pour les joueurs ou les gardiens. */
export function presenterFinalesJ2(params: {
  etat: EtatFinalesVitesse;
  horaires: Horaires;
  nowMs: number;
  accueil: boolean;
  def: DefinitionFinales;
}): FinalesJ2Response {
  const { etat, horaires, nowMs, accueil, def } = params;
  const fige = etat.tirage.length > 0;
  const tirage = fige ? etat.tirage : tirageProvisoire(etat, def);
  const tableau = construireTableau(tirage, etat.resultats, def);
  const parId = new Map(tirage.map((q) => [q.taJoueurId, q]));
  const base = (q: Qualifie) => ({
    id: String(q.taJoueurId),
    name: `${q.prenom} ${q.nom}`.trim(),
    teamId: String(q.taEquipeId),
    teamName: etat.equipes.get(q.taEquipeId) ?? null,
    rangJ1: q.rangJ1,
    tempsJ1Ms: q.tempsJ1Ms,
  });

  const joueursDe = (course: CourseFinale): SlotPlayer[] => {
    const arriveeDe = new Map(
      (course.arrivees ?? []).map((a) => [a.taJoueurId, a]),
    );
    // Course validée : ordre d'arrivée ; sinon ordre des couloirs.
    const ordre = course.arrivees?.map((a) => a.taJoueurId) ?? course.partants;
    return ordre.map((id) => {
      const arrivee = arriveeDe.get(id);
      const status = statutJoueur(course, id);
      return {
        ...base(parId.get(id)!),
        ...(status ? { status } : {}),
        ...(arrivee ? { place: arrivee.place, abandon: arrivee.abandon } : {}),
      };
    });
  };

  const slots: Record<SlotId, SlotPlayer[]> = {};
  const courses: Record<SlotId, { statut: StatutCourse }> = {};
  const phases: Partial<Record<TourFinale, Phase>> = {};
  for (const tour of def.tours) {
    const t = tableau.tours[tour];
    for (const course of t.courses) {
      const cle = cleCourse(tour, course.numero);
      slots[cle] = joueursDe(course);
      courses[cle] = { statut: course.statut };
    }
    const debut = horaires[tour];
    const jouable = t.courses.some((c) => c.statut === 'A_COURIR');
    const visible = t.courses.some((c) => c.partants.length > 0);
    const commence =
      t.validees > 0 || (jouable && debut !== null && nowMs >= debut.getTime());
    phases[tour] = {
      label: LIBELLE_TOUR[tour],
      scheduledAt: normalizeTournamentDateTimeIso(debut),
      status:
        t.validees === t.total ? 'finished' : commence ? 'ongoing' : 'planned',
      visible,
      homeVisible: accueil && visible,
    };
  }

  return {
    format: 'J2_2027',
    slots,
    winnerId: tableau.vainqueur === null ? null : String(tableau.vainqueur),
    phases,
    courses,
    fige,
    qualifies: tableau.qualifies.map((q) => ({ ...base(q), quart: q.quart })),
  };
}

function statutJoueur(
  course: CourseFinale,
  id: number,
): SlotStatus | undefined {
  if (course.tour === 'F') {
    return course.statut === 'VALIDEE' && course.qualifies[0] === id
      ? 'winner'
      : 'finalist';
  }
  return course.qualifies.includes(id) ? 'qualified' : undefined;
}

/** Composition calculée depuis le J1 ; vide s'il manque des temps. */
function tirageProvisoire(
  etat: EtatFinalesVitesse,
  def: DefinitionFinales,
): Qualifie[] {
  try {
    return composerQuarts(qualifierJ1(etat.candidats, def), def);
  } catch (err) {
    if (err instanceof FinalesImpossiblesError) return [];
    throw err;
  }
}
