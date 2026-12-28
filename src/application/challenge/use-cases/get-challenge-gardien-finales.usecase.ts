import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_GARDIEN_J3_REPOSITORY,
  ChallengeGardienJ3Repository,
  type ChallengeGardienJ3Player,
} from '@/domain/challenge/repositories/challenge-gardien-j3.repository';
import {
  CHALLENGE_FINALES_VITESSE_READER,
  ChallengeFinalesVitesseReader,
} from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import {
  DISCIPLINE_VITESSE_GARDIENS,
  FINALES_GARDIENS,
  type StatutCourse,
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

export type ChallengeGardienFinalesResponse = {
  /** J2_2027 : tables challenge_finales_* ; HERITE : colonnes GARDIEN_DF/F/V. */
  format: 'J2_2027' | 'HERITE';
  slots: Record<SlotId, SlotPlayer[]>;
  winnerId: string | null;
  phases: Partial<Record<'DF' | 'F', Phase>>;
  courses?: Record<SlotId, { statut: StatutCourse }>;
  fige?: boolean;
  /** `quart` : numéro de la demie. */
  qualifies?: QualifieVitesse[];
};

const aDesFinalesHeritees = (players: ChallengeGardienJ3Player[]): boolean =>
  players.some((p) => [p.df, p.f, p.v].some((v) => (v ?? '').trim()));

/**
 * Finale vitesse des gardiens vue du public (Arch A5) : mêmes règles que les
 * joueurs (GetChallengeVitesseFinalesUseCase), avec repli sur GARDIEN_DF/F/V
 * pour les éditions héritées. Les horaires viennent des créneaux de l'agenda.
 */
@Injectable()
export class GetChallengeGardienFinalesUseCase {
  constructor(
    @Inject(CHALLENGE_GARDIEN_J3_REPOSITORY)
    private readonly repository: ChallengeGardienJ3Repository,
    @Inject(MATCH_REPOSITORY)
    private readonly matchRepository: MatchRepository,
    @Inject(CHALLENGE_FINALES_VITESSE_READER)
    private readonly finales: ChallengeFinalesVitesseReader,
  ) {}

  async execute(): Promise<ChallengeGardienFinalesResponse> {
    const [players, matches, etat, creneaux] = await Promise.all([
      this.repository.findAll(),
      this.matchRepository.findAll(),
      this.finales.lireEtat(DISCIPLINE_VITESSE_GARDIENS),
      this.finales.lireCreneauxChallenge(),
    ]);
    const nowMs = Date.now();
    const accueil = finalesVisiblesAccueil(matches, nowMs);

    // GARDIEN_DF/F/V n'est plus jamais écrit : rempli sans tirage figé, il
    // contient encore les résultats d'une édition héritée.
    if (!etat || (etat.tirage.length === 0 && aDesFinalesHeritees(players))) {
      const dernierJour = getTournamentDateKeys(matches).at(-1) ?? null;
      return this.reponseHeritee(
        players,
        horairesDuJour(creneaux, dernierJour, FINALES_GARDIENS),
        nowMs,
        accueil,
      );
    }
    return presenterFinalesJ2({
      etat,
      horaires: horairesDuJour(
        creneaux,
        getTournamentDayDateKey(matches, 'J2'),
        FINALES_GARDIENS,
      ),
      nowMs,
      accueil,
      def: FINALES_GARDIENS,
    });
  }

  private reponseHeritee(
    players: ChallengeGardienJ3Player[],
    horaires: Horaires,
    nowMs: number,
    accueil: boolean,
  ): ChallengeGardienFinalesResponse {
    const slots: Record<SlotId, SlotPlayer[]> = { F1: [] };
    let winnerId: string | null = null;
    const ajouter = (
      slot: SlotId,
      player: ChallengeGardienJ3Player,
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
      const dfSlot = parseSlot(
        (player.df ?? '').trim().toUpperCase(),
        /^DF\d+$/,
      );
      const hasF = (player.f ?? '').trim().toUpperCase() === 'F';
      const hasV = (player.v ?? '').trim().length > 0;
      if (dfSlot) {
        ajouter(dfSlot, player, hasF || hasV ? 'qualified' : undefined);
      }
      if (hasF || hasV) ajouter('F1', player, hasV ? 'winner' : 'finalist');
      if (hasV) winnerId = player.id;
    }

    const hasDf = Object.keys(slots).some((id) => id.startsWith('DF'));
    const hasF = slots.F1.length > 0;
    const phase = (
      tour: 'DF' | 'F',
      label: string,
      hasPlayers: boolean,
      observedFinished: boolean,
    ): Phase => ({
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
    });

    return {
      format: 'HERITE',
      slots,
      winnerId,
      phases: {
        DF: phase('DF', 'Demi-finale', hasDf, hasF),
        F: phase('F', 'Finale', hasF, winnerId !== null),
      },
    };
  }
}
