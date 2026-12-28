import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_MITRAILLETTE_READER,
  ChallengeMitrailletteReader,
} from '@/domain/challenge/repositories/challenge-mitraillette.reader';
import {
  CHALLENGE_FINALES_VITESSE_READER,
  ChallengeFinalesVitesseReader,
} from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import { horaireMitraillette } from '@/domain/challenge/services/finales-vitesse';
import {
  classerMitraillette,
  fileMitraillette,
} from '@/domain/challenge/services/mitraillette';
import {
  MATCH_REPOSITORY,
  MatchRepository,
} from '@/domain/match/repositories/match.repository';
import {
  getTournamentDayDateKey,
  normalizeTournamentDateTimeIso,
} from '@/application/shared/tournament-time.utils';
import { parisDateKey } from '@/infrastructure/persistence/mysql/date-paris.utils';

export type ClasseMitraillettePublic = {
  rang: number;
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  buts: number;
  resultatMs: number;
  tempsGammesMs: number | null;
};

export type ChallengeMitrailletteResponse = {
  /** Faux si la saisie du challenge n'existe pas en base (migration absente). */
  disponible: boolean;
  penaliteButS: number | null;
  scheduledAt: string | null;
  passes: number;
  total: number;
  classement: ClasseMitraillettePublic[];
};

/** Classement public de la mitraillette des gardiens (J2). */
@Injectable()
export class GetChallengeMitrailletteUseCase {
  constructor(
    @Inject(CHALLENGE_MITRAILLETTE_READER)
    private readonly reader: ChallengeMitrailletteReader,
    @Inject(CHALLENGE_FINALES_VITESSE_READER)
    private readonly agenda: ChallengeFinalesVitesseReader,
    @Inject(MATCH_REPOSITORY)
    private readonly matchRepository: MatchRepository,
  ) {}

  async execute(): Promise<ChallengeMitrailletteResponse> {
    const [etat, creneaux, matches] = await Promise.all([
      this.reader.lireEtat(),
      this.agenda.lireCreneauxChallenge(),
      this.matchRepository.findAll(),
    ]);
    const jour2 = getTournamentDayDateKey(matches, 'J2');
    const scheduledAt = normalizeTournamentDateTimeIso(
      horaireMitraillette(
        creneaux.filter((c) => parisDateKey(c.debut) === jour2),
      ),
    );
    if (!etat) {
      return {
        disponible: false,
        penaliteButS: null,
        scheduledAt,
        passes: 0,
        total: 0,
        classement: [],
      };
    }
    const { passes, total } = fileMitraillette(etat.gardiens);
    return {
      disponible: true,
      penaliteButS: etat.penaliteButS,
      scheduledAt,
      passes,
      total,
      classement: classerMitraillette(etat.gardiens, etat.penaliteButS).map(
        ({ gardien: g, rang, buts, resultatMs }) => ({
          rang,
          id: String(g.taJoueurId),
          name: `${g.prenom} ${g.nom}`.trim(),
          teamId: String(g.taEquipeId),
          teamName: g.equipeNom,
          buts,
          resultatMs,
          tempsGammesMs: g.tempsGammesMs,
        }),
      ),
    };
  }
}
