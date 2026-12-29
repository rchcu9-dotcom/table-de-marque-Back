import { Injectable } from '@nestjs/common';
import { Match } from '@/domain/match/entities/match.entity';
import { MatchRepository } from '@/domain/match/repositories/match.repository';
import { PrismaService } from './prisma.service';
import { SURFACE_BY_COMPETITION, JourKey } from './match-enrichment.mapping';
import {
  buildTeamLogoUrl,
  toUiPouleCode,
  pouleDisplayName,
  normalizeKey,
} from './mysql-utils';
import {
  MatchEnrichmentService,
  TaMatchRow,
  TaEquipeRow,
  TaJoueurChallengeRow,
} from './match-enrichment.service';
import {
  indexerRattachements,
  Rattachement,
  RattachementRow,
} from './rattachement-groupe.mapping';
import { lireSiTablePresente } from './table-absente';
import { statutDepuisLive } from '@/domain/match/services/statut-live';

type MatchLiveRow = {
  numMatch: number;
  etat: string;
  score1Cache: number;
  score2Cache: number;
  vainqueurTabEquipeId: number | null;
};

/** Côté du vainqueur aux tirs au but ; null s'il n'y en a pas ou s'il ne joue pas ce match. */
function coteVainqueurTab(
  row: TaMatchRow,
  live: MatchLiveRow | null,
): 'A' | 'B' | null {
  const id = live?.vainqueurTabEquipeId;
  if (id == null) return null;
  if (id === row.EQUIPE_ID1) return 'A';
  if (id === row.EQUIPE_ID2) return 'B';
  return null;
}

@Injectable()
export class MySqlMatchRepository implements MatchRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enrichment: MatchEnrichmentService,
  ) {}

  create(match: Match): Promise<Match> {
    void match;
    return Promise.reject(new Error('MySQL repository is read-only.'));
  }

  update(match: Match): Promise<Match> {
    void match;
    return Promise.reject(new Error('MySQL repository is read-only.'));
  }

  delete(id: string): Promise<void> {
    void id;
    return Promise.reject(new Error('MySQL repository is read-only.'));
  }

  async findAll(): Promise<Match[]> {
    const [matchRows, equipeRows, joueurRows, rattachements, liveByNumMatch] =
      await Promise.all([
        this.prisma.$queryRaw<TaMatchRow[]>`
        SELECT NUM_MATCH, MATCH_CASE, EQUIPE1, EQUIPE2, EQUIPE_ID1, EQUIPE_ID2,
               SCORE1, SCORE2, ECART, ETAT,
               DATE_FORMAT(DATEHEURE, '%Y-%m-%d %H:%i:%s') AS DATEHEURE_SQL,
               SURFACAGE
        FROM TA_MATCHS
        ORDER BY DATEHEURE ASC, NUM_MATCH ASC
      `,
        this.prisma.$queryRaw<TaEquipeRow[]>`
        SELECT e.ID, e.EQUIPE, e.IMAGE,
               DATE_FORMAT(MIN(c.CHALLENGE_SAMEDI), '%Y-%m-%d %H:%i:%s') AS CHALLENGE_SAMEDI_SQL
        FROM ta_equipes e
        LEFT JOIN ta_classement c ON c.EQUIPE_ID = e.ID
        GROUP BY e.ID, e.EQUIPE, e.IMAGE
      `,
        this.prisma.$queryRaw<TaJoueurChallengeRow[]>`
        SELECT ID, EQUIPE_ID, POSITION, TIME_VITESSE, TIME_SLALOM, TIR1, TIR2, TIR3,
               GARDIEN_TIME_VITESSE, GARDIEN_TIME_ATELIER
        FROM ta_joueurs
      `,
        this.lireRattachements(),
        this.lireMatchsLive(),
      ]);

    const equipeById = new Map<number, TaEquipeRow>();
    const equipeByName = new Map<string, TaEquipeRow>();
    equipeRows.forEach((row) => {
      equipeById.set(row.ID, row);
      equipeByName.set(normalizeKey(row.EQUIPE), row);
    });

    const filteredMatches = matchRows.filter((row) => row.SURFACAGE === 0);
    const jourByDate = this.enrichment.buildJourMapping(filteredMatches);
    const dayPouleMap = this.enrichment.buildPouleMapByDay(
      filteredMatches,
      jourByDate,
      equipeById,
    );

    const enriched = filteredMatches.map((row) => {
      const matchDate = this.enrichment.toMatchDate(row);
      const jour = jourByDate.get(this.enrichment.toDateKey(matchDate)) ?? null;
      const competitionType =
        row.NUM_MATCH > 100 ? ('3v3' as const) : ('5v5' as const);
      const surface =
        SURFACE_BY_COMPETITION[competitionType] ??
        SURFACE_BY_COMPETITION['5v5'];
      // La table de marque fait foi ; sans ligne match_live (données héritées),
      // on garde l'horaire en 3v3 et TA_MATCHS.ETAT en 5v5.
      const live = liveByNumMatch.get(row.NUM_MATCH) ?? null;
      const status = live
        ? statutDepuisLive(live.etat)
        : competitionType === '3v3'
          ? this.enrichment.mapStatusFromSchedule(matchDate, 30)
          : this.enrichment.mapStatus(row.ETAT);
      const score1 = live ? live.score1Cache : row.SCORE1;
      const score2 = live ? live.score2Cache : row.SCORE2;
      const scoreA = status === 'planned' ? null : (score1 ?? null);
      const scoreB = status === 'planned' ? null : (score2 ?? null);

      let dbLikePouleCode: string | null = null;
      if (competitionType === '5v5' && jour === 'J1') {
        dbLikePouleCode = dayPouleMap.J1.get(row.NUM_MATCH) ?? null;
      } else if (competitionType === '5v5' && jour === 'J2') {
        dbLikePouleCode = dayPouleMap.J2.get(row.NUM_MATCH) ?? null;
      } else if (competitionType === '5v5' && jour === 'J3') {
        dbLikePouleCode = this.enrichment.inferJ3PouleCode(row);
      }

      // A6 : un match rattaché à un groupe du graphe prend son code, son nom et sa phase.
      const rattachement = rattachements.get(row.NUM_MATCH) ?? null;
      const pouleCode = rattachement
        ? rattachement.codePoule
        : toUiPouleCode(dbLikePouleCode);
      const pouleName = rattachement
        ? rattachement.groupeNom
        : pouleDisplayName(pouleCode);
      const phase = rattachement
        ? rattachement.phase
        : this.enrichment.resolvePhase(jour as JourKey | null, pouleCode);

      return new Match(
        String(row.NUM_MATCH),
        matchDate,
        row.EQUIPE1,
        row.EQUIPE2,
        status,
        scoreA,
        scoreB,
        buildTeamLogoUrl(
          (row.EQUIPE_ID1 ? equipeById.get(row.EQUIPE_ID1)?.EQUIPE : null) ??
            row.EQUIPE1,
        ),
        buildTeamLogoUrl(
          (row.EQUIPE_ID2 ? equipeById.get(row.EQUIPE_ID2)?.EQUIPE : null) ??
            row.EQUIPE2,
        ),
        pouleCode,
        pouleName,
        competitionType,
        surface,
        phase,
        jour,
        row.ECART ?? null,
        rattachement?.groupeId ?? null,
        rattachement?.groupeNom ?? null,
        rattachement?.phaseId ?? null,
        rattachement?.phaseNom ?? null,
        coteVainqueurTab(row, live),
      );
    });

    const challengeProgressByTeam =
      this.enrichment.buildChallengeProgressByTeam(joueurRows);
    const challengeMatches = this.enrichment.buildChallengeMatches(
      equipeRows,
      challengeProgressByTeam,
    );
    const all = [...enriched, ...challengeMatches];
    return all.sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  /**
   * ADR-008 : rattachements de l'édition de la dernière confirmation (celle qui a
   * écrit TA_MATCHS). Jointure interne sur le graphe : un groupe supprimé depuis
   * est ignoré. Table absente (prod pas encore migrée) ⇒ aucun rattachement.
   */
  private lireRattachements(): Promise<Map<number, Rattachement>> {
    return lireSiTablePresente(
      'planning_match_groupes',
      async () =>
        indexerRattachements(
          await this.prisma.$queryRaw<RattachementRow[]>`
            SELECT pmg.num_match, pmg.groupe_id, pmg.phase_id, pmg.code_poule,
                   g.nom AS groupe_nom, p.nom AS phase_nom, p.ordre AS phase_ordre,
                   (SELECT MAX(p2.ordre) FROM format_phases p2
                     WHERE p2.edition_id = pmg.edition_id) AS phase_ordre_max
            FROM planning_match_groupes pmg
            JOIN format_groupes g ON g.id = pmg.groupe_id
            JOIN format_phases p ON p.id = pmg.phase_id
            WHERE pmg.edition_id = (
              SELECT pc.edition_id FROM planning_confirmations pc
              ORDER BY pc.confirmed_at DESC, pc.id DESC
              LIMIT 1
            )
          `,
        ),
      new Map<number, Rattachement>(),
    );
  }

  /** États et scores saisis à la table de marque ; table absente ⇒ données héritées seules. */
  private lireMatchsLive(): Promise<Map<number, MatchLiveRow>> {
    return lireSiTablePresente(
      'match_live',
      async () => {
        const rows = await this.prisma.matchLive.findMany({
          select: {
            numMatch: true,
            etat: true,
            score1Cache: true,
            score2Cache: true,
            vainqueurTabEquipeId: true,
          },
        });
        return new Map<number, MatchLiveRow>(
          rows.map((row) => [row.numMatch, row]),
        );
      },
      new Map<number, MatchLiveRow>(),
    );
  }

  async findById(id: string): Promise<Match | null> {
    const all = await this.findAll();
    return all.find((m) => m.id === id) ?? null;
  }
}
