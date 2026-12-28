import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_VITESSE_J3_REPOSITORY,
  ChallengeVitesseJ3Repository,
  type ChallengeVitesseJ3Player,
} from '@/domain/challenge/repositories/challenge-vitesse-j3.repository';
import {
  CHALLENGE_FINALES_VITESSE_READER,
  ChallengeFinalesVitesseReader,
} from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import {
  FINALES_JOUEURS,
  type StatutCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  MATCH_REPOSITORY,
  MatchRepository,
} from '@/domain/match/repositories/match.repository';
import {
  getTournamentDateKeys,
  getTournamentDayDateKey,
  normalizeTournamentDateTimeIso,
} from '@/application/shared/tournament-time.utils';
import {
  finalesVisiblesAccueil,
  horairesDuJour,
  parseSlot,
  presenterFinalesJ2,
  statutPhaseHeritee,
  type Horaires,
  type Phase,
  type QualifieVitesse,
  type SlotId,
  type SlotPlayer,
  type SlotStatus,
} from '../services/presenter-finales-j2';

export type {
  PhaseStatus,
  QualifieVitesse,
  SlotId,
  SlotPlayer,
  SlotStatus,
} from '../services/presenter-finales-j2';

export type ChallengeVitesseFinalesResponse = {
  /** J2_2027 : tables challenge_finales_* ; HERITE : colonnes QF/DF/F/V. */
  format?: 'J2_2027' | 'HERITE';
  slots: Record<SlotId, SlotPlayer[]>;
  winnerId?: string | null;
  phases?: Record<TourFinale, Phase>;
  courses?: Record<SlotId, { statut: StatutCourse }>;
  /** Vrai dès la première course validée ; faux : composition provisoire. */
  fige?: boolean;
  qualifies?: QualifieVitesse[];
};

const aDesFinalesHeritees = (players: ChallengeVitesseJ3Player[]): boolean =>
  players.some((p) => [p.qf, p.df, p.f, p.v].some((v) => (v ?? '').trim()));

/**
 * Finales vitesse des joueurs, vues du public (Arch A5) : tables
 * challenge_finales_* (édition 2027), sinon colonnes ta_joueurs.QF/DF/F/V
 * (éditions héritées). Les horaires viennent des créneaux de l'agenda.
 */
@Injectable()
export class GetChallengeVitesseFinalesUseCase {
  constructor(
    @Inject(CHALLENGE_VITESSE_J3_REPOSITORY)
    private readonly repository: ChallengeVitesseJ3Repository,
    @Inject(MATCH_REPOSITORY)
    private readonly matchRepository: MatchRepository,
    @Inject(CHALLENGE_FINALES_VITESSE_READER)
    private readonly finales: ChallengeFinalesVitesseReader,
  ) {}

  async execute(): Promise<ChallengeVitesseFinalesResponse> {
    const [players, matches, etat, creneaux] = await Promise.all([
      this.repository.findAll(),
      this.matchRepository.findAll(),
      this.finales.lireEtat(),
      this.finales.lireCreneauxChallenge(),
    ]);
    const nowMs = Date.now();
    const accueil = finalesVisiblesAccueil(matches, nowMs);

    // QF/DF/F/V n'est plus jamais écrit : s'il est rempli et que rien n'est
    // figé, ta_joueurs contient encore les résultats d'une édition héritée.
    const herite =
      !etat || (etat.tirage.length === 0 && aDesFinalesHeritees(players));
    if (herite) {
      const dernierJour = getTournamentDateKeys(matches).at(-1) ?? null;
      return this.reponseHeritee(
        players,
        horairesDuJour(creneaux, dernierJour),
        nowMs,
        accueil,
      );
    }
    return presenterFinalesJ2({
      etat,
      horaires: horairesDuJour(
        creneaux,
        getTournamentDayDateKey(matches, 'J2'),
      ),
      nowMs,
      accueil,
      def: FINALES_JOUEURS,
    }) as ChallengeVitesseFinalesResponse;
  }

  private reponseHeritee(
    players: ChallengeVitesseJ3Player[],
    horaires: Horaires,
    nowMs: number,
    accueil: boolean,
  ): ChallengeVitesseFinalesResponse {
    const slots: Record<SlotId, SlotPlayer[]> = { F1: [] };
    let winnerId: string | null = null;
    const ajouter = (
      slot: SlotId,
      player: ChallengeVitesseJ3Player,
      status?: SlotStatus,
    ) => {
      (slots[slot] ??= []).push({
        id: player.id,
        name: player.name,
        teamId: player.teamId,
        teamName: player.teamName,
        status,
      });
    };

    for (const player of players) {
      const df = (player.df ?? '').trim().toUpperCase();
      const qfSlot = parseSlot(
        (player.qf ?? '').trim().toUpperCase(),
        /^QF\d+$/,
      );
      const dfSlot = parseSlot(df, /^DF\d+$/);
      const hasDf = df.length > 0;
      const hasF = (player.f ?? '').trim().toUpperCase() === 'F';
      const hasV = (player.v ?? '').trim().length > 0;

      if (qfSlot) {
        ajouter(
          qfSlot,
          player,
          hasDf || hasF || hasV ? 'qualified' : undefined,
        );
      }
      if (dfSlot) {
        ajouter(dfSlot, player, hasF || hasV ? 'qualified' : undefined);
      }
      if (hasF || hasV) ajouter('F1', player, hasV ? 'winner' : 'finalist');
      if (hasV) winnerId = player.id;
    }

    const occupe = (tour: TourFinale): boolean =>
      Object.entries(slots).some(
        ([id, joueurs]) =>
          new RegExp(`^${tour}\\d+$`).test(id) && joueurs.length > 0,
      );
    const hasDf = occupe('DF');
    const hasF = occupe('F');
    const hasWinner = winnerId !== null;
    const phase = (
      tour: TourFinale,
      label: string,
      observedFinished: boolean,
    ): Phase => {
      const hasPlayers = occupe(tour);
      return {
        label,
        scheduledAt: normalizeTournamentDateTimeIso(horaires[tour]),
        status: statutPhaseHeritee({
          hasPlayers,
          observedFinished,
          nowMs,
          debut: horaires[tour],
        }),
        visible: hasPlayers,
        homeVisible: accueil && hasPlayers,
      };
    };

    return {
      format: 'HERITE',
      slots,
      winnerId,
      phases: {
        QF: phase('QF', 'Quart de finale', hasDf || hasF || hasWinner),
        DF: phase('DF', 'Demi-finale', hasF || hasWinner),
        F: phase('F', 'Finale', hasWinner),
      },
    };
  }
}
