import { Injectable } from '@nestjs/common';
import {
  PENALITE_PORTE_DEFAUT_MS,
  TentativeAtelier,
} from '@/domain/challenge/entities/tentative-atelier.entity';
import { penaliteOuDefaut } from '@/challenge-saisie/domain/atelier-saisie';
import { TentativeAtelierRepository } from '@/domain/challenge/repositories/tentative-atelier.repository';
import {
  ATELIER_ID,
  atelierSaisi,
  estGardien,
  PerfsChallengeTa,
} from '@/domain/challenge/services/atelier-saisi';
import { PrismaService } from './prisma.service';
import { parseParisSqlDateTime } from './date-paris.utils';
import { parseTempsMs } from '@/challenge-saisie/domain/temps-ta';

type TaJoueurRow = PerfsChallengeTa & {
  ID: number;
  EQUIPE_ID: number;
  NB_PORTES: number | null;
  TEMPS_TOTAL: string | null;
  GARDIEN_NB_BUT: number | null;
  GARDIEN_TIME_TOTAL: number | null;
};

type TaEquipeRow = {
  ID: number;
  CHALLENGE_SAMEDI_SQL: string | null;
};

@Injectable()
export class MySqlTentativeAtelierRepository extends TentativeAtelierRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  create(tentative: TentativeAtelier): Promise<TentativeAtelier> {
    void tentative;
    return Promise.reject(new Error('MySQL repository is read-only.'));
  }

  clear(): Promise<void> {
    return Promise.reject(new Error('MySQL repository is read-only.'));
  }

  async findAll(): Promise<TentativeAtelier[]> {
    const [joueurs, equipes, penaliteMs] = await Promise.all([
      this.prisma.$queryRaw<TaJoueurRow[]>`
        SELECT ID, EQUIPE_ID, POSITION, TIME_VITESSE, TIME_SLALOM, NB_PORTES, TIR1, TIR2, TIR3,
               TEMPS_TOTAL, GARDIEN_TIME_VITESSE, GARDIEN_TIME_ATELIER, GARDIEN_NB_BUT, GARDIEN_TIME_TOTAL
        FROM ta_joueurs
      `,
      this.prisma.$queryRaw<TaEquipeRow[]>`
        SELECT e.ID,
               DATE_FORMAT(MIN(c.CHALLENGE_SAMEDI), '%Y-%m-%d %H:%i:%s') AS CHALLENGE_SAMEDI_SQL
        FROM ta_equipes e
        LEFT JOIN ta_classement c ON c.EQUIPE_ID = e.ID
        GROUP BY e.ID
      `,
      this.penalitePorteMs(),
    ]);

    const challengeByEquipe = new Map<number, Date>();
    equipes.forEach((row) => {
      const challengeDate = parseParisSqlDateTime(row.CHALLENGE_SAMEDI_SQL);
      if (challengeDate) {
        challengeByEquipe.set(row.ID, challengeDate);
      }
    });

    const attempts: TentativeAtelier[] = [];
    joueurs.forEach((row) => {
      const baseDate = challengeByEquipe.get(row.EQUIPE_ID) ?? new Date();

      if (estGardien(row)) {
        const gardienVitesse = row.GARDIEN_TIME_VITESSE ?? 0;
        const gardienAtelier = row.GARDIEN_TIME_ATELIER ?? 0;
        const gardienNbBut = row.GARDIEN_NB_BUT ?? 0;
        const gardienTempsTotal = row.GARDIEN_TIME_TOTAL ?? 0;

        if (atelierSaisi(row, 'gardien_vitesse')) {
          attempts.push(
            new TentativeAtelier(
              `${row.ID}-gardien-vitesse`,
              'atelier-gardien-vitesse',
              String(row.ID),
              'vitesse',
              { type: 'vitesse', tempsMs: gardienVitesse },
              baseDate,
            ),
          );
        }
        if (atelierSaisi(row, 'gardien_arret')) {
          attempts.push(
            new TentativeAtelier(
              `${row.ID}-gardien-arret`,
              'atelier-gardien-arret',
              String(row.ID),
              'gardien_arret',
              {
                type: 'gardien_arret',
                tempsMs: gardienAtelier,
                nbButs: gardienNbBut,
                tempsTotal: gardienTempsTotal,
              },
              baseDate,
            ),
          );
        }
      } else {
        const vitesse = Math.max(0, row.TIME_VITESSE ?? 0);
        const slalom = Math.max(0, row.TIME_SLALOM ?? 0);
        const penalites = Math.max(0, row.NB_PORTES ?? 0);
        const tirs = [row.TIR1, row.TIR2, row.TIR3].map((v) =>
          typeof v === 'number' ? v : 0,
        );
        const total = tirs.reduce((a, b) => a + b, 0);

        const tempsTotal = parseTempsMs(row.TEMPS_TOTAL);
        // Une tentative n'existe que si l'atelier a été saisi : non saisi ≠ 0.
        if (atelierSaisi(row, 'vitesse')) {
          attempts.push(
            new TentativeAtelier(
              `${row.ID}-vitesse`,
              ATELIER_ID.vitesse,
              String(row.ID),
              'vitesse',
              {
                type: 'vitesse',
                tempsMs: vitesse,
                ...(tempsTotal > 0 ? { tempsTotal } : {}),
              },
              baseDate,
            ),
          );
        }
        if (atelierSaisi(row, 'tir')) {
          attempts.push(
            new TentativeAtelier(
              `${row.ID}-tir`,
              ATELIER_ID.tir,
              String(row.ID),
              'tir',
              { type: 'tir', tirs, totalPoints: total },
              baseDate,
            ),
          );
        }
        if (atelierSaisi(row, 'glisse')) {
          attempts.push(
            new TentativeAtelier(
              `${row.ID}-glisse`,
              ATELIER_ID.glisse,
              String(row.ID),
              'glisse_crosse',
              {
                type: 'glisse_crosse',
                tempsMs: slalom,
                penalites,
                ...(penaliteMs !== PENALITE_PORTE_DEFAUT_MS
                  ? { penaliteMs }
                  : {}),
              },
              baseDate,
            ),
          );
        }
      }
    });

    return attempts;
  }

  /**
   * Pénalité par porte de l'édition active (insc_editions.challenge_penalite_porte_s,
   * migration 20261226000000). Lue en SQL brut : colonne absente, NULL ou
   * invalide → défaut de 5 s, sans jamais casser la lecture publique.
   */
  private async penalitePorteMs(): Promise<number> {
    try {
      const rows = await this.prisma.$queryRaw<
        { porte: number | bigint | null }[]
      >`
        SELECT challenge_penalite_porte_s AS porte
        FROM insc_editions
        WHERE etape <> 'CREATION_NOUVEAU_TOURNOI'
        ORDER BY created_at DESC
        LIMIT 1
      `;
      const porte = Array.isArray(rows) ? rows[0]?.porte : null;
      return penaliteOuDefaut(porte) * 1000;
    } catch {
      return PENALITE_PORTE_DEFAUT_MS;
    }
  }

  async findByAtelier(atelierId: string): Promise<TentativeAtelier[]> {
    const all = await this.findAll();
    return all.filter((t) => t.atelierId === atelierId);
  }
}
