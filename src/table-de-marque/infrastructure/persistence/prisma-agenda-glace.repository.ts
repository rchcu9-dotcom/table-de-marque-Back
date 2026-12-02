import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { MySqlMatchRepository } from '@/infrastructure/persistence/mysql/mysql-match.repository';
import {
  MatchEnrichmentService,
  TaMatchRow,
} from '@/infrastructure/persistence/mysql/match-enrichment.service';
import {
  AgendaGlaceRepository,
  AgendaLigne,
  AgendaLigneMatch,
  JourTournoi,
} from '../../domain/repositories/agenda-glace.repository';

type LigneBrute = Pick<
  TaMatchRow,
  | 'NUM_MATCH'
  | 'EQUIPE1'
  | 'EQUIPE2'
  | 'EQUIPE_ID1'
  | 'EQUIPE_ID2'
  | 'SCORE1'
  | 'SCORE2'
  | 'ETAT'
  | 'DATEHEURE_SQL'
  | 'SURFACAGE'
>;

/**
 * Agenda de la glace pour la table de marque, lu directement dans TA_MATCHS :
 * jamais via MATCH_REPOSITORY, mis en cache (SWR) et dont le pilote dépend de
 * l'environnement. L'enrichissement des matchs (jour, poule, phase) réutilise
 * MySqlMatchRepository instancié sans cache, pour ne pas dupliquer ses règles.
 */
@Injectable()
export class PrismaAgendaGlaceRepository implements AgendaGlaceRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly enrichment: MatchEnrichmentService,
  ) {}

  async findLignes(): Promise<AgendaLigne[]> {
    const [lignes, matchs] = await Promise.all([
      this.prisma.$queryRaw<LigneBrute[]>`
        SELECT NUM_MATCH, EQUIPE1, EQUIPE2, EQUIPE_ID1, EQUIPE_ID2,
               SCORE1, SCORE2, ETAT,
               DATE_FORMAT(DATEHEURE, '%Y-%m-%d %H:%i:%s') AS DATEHEURE_SQL,
               SURFACAGE
        FROM TA_MATCHS
        ORDER BY DATEHEURE ASC, NUM_MATCH ASC
      `,
      new MySqlMatchRepository(this.prisma, this.enrichment).findAll(),
    ]);

    const enrichiParNum = new Map(
      matchs
        .filter((m) => m.competitionType !== 'challenge')
        .map((m) => [Number(m.id), m]),
    );
    // Jour d'un surfaçage : celui des matchs de la même date.
    const jourParDate = new Map<string, JourTournoi>();
    for (const m of enrichiParNum.values()) {
      if (m.jour) jourParDate.set(this.enrichment.toDateKey(m.date), m.jour);
    }

    const resultat: AgendaLigne[] = [];
    for (const ligne of lignes) {
      const debut = this.enrichment.toMatchDate(ligne as TaMatchRow);
      const numMatch = Number(ligne.NUM_MATCH);

      if (Number(ligne.SURFACAGE) !== 0) {
        resultat.push({
          type: 'surfacage',
          numLigne: numMatch,
          debut,
          jour: jourParDate.get(this.enrichment.toDateKey(debut)) ?? null,
          surface: 'GG',
        });
        continue;
      }

      const m = enrichiParNum.get(numMatch);
      if (!m) continue;
      const competitionType =
        m.competitionType as AgendaLigneMatch['competitionType'];
      resultat.push({
        type: 'match',
        numMatch,
        debut,
        jour: m.jour,
        surface: m.surface,
        competitionType,
        pouleCode: m.pouleCode ?? null,
        pouleName: m.pouleName ?? null,
        phase: m.phase,
        equipe1Nom: ligne.EQUIPE1,
        equipe2Nom: ligne.EQUIPE2,
        equipeId1: this.idOuNull(ligne.EQUIPE_ID1),
        equipeId2: this.idOuNull(ligne.EQUIPE_ID2),
        etatTaMatchs: ligne.ETAT ?? '',
        score1: ligne.SCORE1 ?? null,
        score2: ligne.SCORE2 ?? null,
      });
    }
    return resultat;
  }

  private idOuNull(id: number | null): number | null {
    return id === null || id === undefined || Number(id) === 0
      ? null
      : Number(id);
  }
}
