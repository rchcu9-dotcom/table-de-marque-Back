import { Injectable } from '@nestjs/common';
import { PlanningPrismaService } from './planning-prisma.service';
import {
  DonneesClassementsGroupes,
  TournoiPublicReader,
} from '../../domain/repositories/tournoi-public.reader';
import { scoreRetenuPourClassement } from '@/domain/equipe/services/score-classement';
import { lireSiTablePresente } from '@/infrastructure/persistence/mysql/table-absente';
import { buildTeamLogoUrl } from '@/infrastructure/persistence/mysql/mysql-utils';
import type {
  EntreeJour,
  EntreeStructure,
} from '../../domain/structure/structure-tournoi';
import {
  cleLibelle,
  DonneesCreneaux,
} from '../../domain/structure/creneaux-publics';
import type { LegacyEntree } from '../../domain/structure/legacy-structure-2026';
import { parseParisSqlDateTime } from '@/infrastructure/persistence/mysql/date-paris.utils';

type MatchRow = { NUM_MATCH: number | bigint; DATEHEURE_SQL: string | null };
type EquipeRow = { ID: number | bigint; EQUIPE: string | null };
type RattachementMatchRow = {
  NUM_MATCH: number | bigint;
  GROUPE_ID: number | bigint;
  EQUIPE1: string | null;
  EQUIPE2: string | null;
  EQUIPE_ID1: number | bigint | null;
  EQUIPE_ID2: number | bigint | null;
  SCORE1: number | bigint | null;
  SCORE2: number | bigint | null;
  ETAT: string | null;
};

/** ADR-008 : rattachement match ↔ groupe (lecture tolérante à son absence). */
const TABLE_RATTACHEMENT = 'planning_match_groupes';
type LegacyRow = EquipeRow & {
  REPAS_SAMEDI: string | null;
  REPAS_DIMANCHE: string | null;
  REPAS_LUNDI: string | null;
  CHALLENGE_SAMEDI: string | null;
};

/** Créneau « affecté » : une équipe ou un libellé placeholder (spec §2.2). */
const AFFECTE = {
  OR: [{ equipeId: { not: null } }, { equipeLabel: { not: null } }],
};

function dateOuNull(valeur: string | null): Date | null {
  try {
    return parseParisSqlDateTime(valeur);
  } catch {
    return null;
  }
}

/**
 * Adaptateur Prisma de `TournoiPublicReader` : **lecture seule**. Le graphe
 * est lu directement (et non via `GetFormatGrapheUseCase`, qui migre
 * paresseusement et donc écrit).
 */
@Injectable()
export class PrismaTournoiPublicReader extends TournoiPublicReader {
  constructor(private readonly prisma: PlanningPrismaService) {
    super();
  }

  async lireStructure(
    editionId: number,
  ): Promise<Omit<EntreeStructure, 'edition'>> {
    const [
      jours,
      matchs,
      activites,
      creneauxAffectes,
      phases,
      liens,
      codes,
      matchsParGroupe,
    ] = await Promise.all([
      this.lireJours(editionId),
      this.lireMatchs(),
      this.prisma.activiteCatalogue.findMany({
        where: { editionId },
        select: { id: true, label: true, dureeParEquipeMin: true },
      }),
      this.prisma.creneauActivite.findMany({
        where: { editionId, ...AFFECTE },
        select: { activiteId: true, date: true },
      }),
      this.prisma.formatPhase.findMany({
        where: { editionId },
        select: {
          id: true,
          nom: true,
          ordre: true,
          jours: { select: { editionJourId: true } },
          groupes: {
            select: {
              id: true,
              phaseId: true,
              nom: true,
              ordre: true,
              formule: true,
              _count: { select: { places: true } },
            },
          },
        },
      }),
      this.prisma.formatLien.findMany({
        where: { groupeSource: { phase: { editionId } } },
        select: {
          groupeSourceId: true,
          rangSource: true,
          etat: true,
          groupeCibleId: true,
        },
        orderBy: { id: 'asc' },
      }),
      this.lireCodesParGroupe(editionId),
      this.lireMatchsParGroupe(editionId),
    ]);
    const graphe =
      phases.length > 0
        ? {
            phases: phases.map((p) => ({
              id: p.id,
              nom: p.nom,
              ordre: p.ordre,
              editionJourIds: p.jours.map((j) => j.editionJourId),
            })),
            groupes: phases.flatMap((p) =>
              p.groupes.map((g) => ({
                id: g.id,
                phaseId: g.phaseId,
                nom: g.nom,
                ordre: g.ordre,
                nbPlaces: g._count.places,
                formule: g.formule,
              })),
            ),
            liens,
          }
        : null;
    const legacy =
      creneauxAffectes.length === 0 && graphe == null
        ? await this.lireLegacy(matchs)
        : null;
    return {
      jours,
      matchs,
      activites,
      creneauxAffectes,
      graphe,
      codesParGroupe: codes,
      matchsParGroupe,
      legacy,
    };
  }

  /** Matchs générés par groupe (spec ux-infos-coherence-avec-formule, D1). */
  private lireMatchsParGroupe(editionId: number): Promise<Map<number, number>> {
    return lireSiTablePresente(
      TABLE_RATTACHEMENT,
      async () => {
        // findMany + décompte en mémoire : quelques dizaines de lignes par édition.
        const rows = await this.prisma.planningMatchGroupe.findMany({
          where: { editionId },
          select: { groupeId: true },
        });
        const out = new Map<number, number>();
        for (const r of rows)
          out.set(r.groupeId, (out.get(r.groupeId) ?? 0) + 1);
        return out;
      },
      new Map<number, number>(),
    );
  }

  /** ADR-008 : code de poule par groupe, depuis le rattachement de l'édition. */
  private lireCodesParGroupe(editionId: number): Promise<Map<number, string>> {
    return lireSiTablePresente(
      TABLE_RATTACHEMENT,
      async () => {
        const rows = await this.prisma.planningMatchGroupe.findMany({
          where: { editionId, codePoule: { not: null } },
          select: { groupeId: true, codePoule: true },
          orderBy: { numMatch: 'asc' },
        });
        const out = new Map<number, string>();
        for (const r of rows) {
          if (r.codePoule && !out.has(r.groupeId))
            out.set(r.groupeId, r.codePoule);
        }
        return out;
      },
      new Map<number, string>(),
    );
  }

  async lireClassementsGroupes(
    editionId: number,
  ): Promise<DonneesClassementsGroupes> {
    const [rows, equipes, lives] = await Promise.all([
      lireSiTablePresente(
        TABLE_RATTACHEMENT,
        () => this.prisma.$queryRaw<RattachementMatchRow[]>`
          SELECT m.NUM_MATCH, g.groupe_id AS GROUPE_ID,
                 m.EQUIPE1, m.EQUIPE2, m.EQUIPE_ID1, m.EQUIPE_ID2,
                 m.SCORE1, m.SCORE2, m.ETAT
          FROM planning_match_groupes g
          JOIN TA_MATCHS m ON m.NUM_MATCH = g.num_match
          WHERE g.edition_id = ${editionId} AND COALESCE(m.SURFACAGE, 0) = 0
          ORDER BY m.DATEHEURE ASC, m.NUM_MATCH ASC
        `,
        [] as RattachementMatchRow[],
      ),
      this.prisma.$queryRaw<EquipeRow[]>`
        SELECT ID, EQUIPE FROM ta_equipes
      `,
      this.prisma.matchLive.findMany({
        select: {
          numMatch: true,
          etat: true,
          score1Cache: true,
          score2Cache: true,
        },
      }),
    ]);
    const liveParNum = new Map(lives.map((l) => [l.numMatch, l]));
    const nullable = (v: number | bigint | null) =>
      v == null ? null : Number(v);
    return {
      matchs: rows.map((r) => {
        const numMatch = Number(r.NUM_MATCH);
        return {
          numMatch,
          groupeId: Number(r.GROUPE_ID),
          equipeId1: nullable(r.EQUIPE_ID1),
          equipeId2: nullable(r.EQUIPE_ID2),
          libelle1: (r.EQUIPE1 ?? '').trim(),
          libelle2: (r.EQUIPE2 ?? '').trim(),
          score: scoreRetenuPourClassement(
            {
              termine: (r.ETAT ?? '').trim().toLowerCase() === 'x',
              score1: nullable(r.SCORE1),
              score2: nullable(r.SCORE2),
            },
            liveParNum.get(numMatch) ?? null,
          ),
        };
      }),
      nomParEquipeId: new Map(
        equipes.map((e) => [Number(e.ID), (e.EQUIPE ?? '').trim()]),
      ),
      logoParNom: (nom) => buildTeamLogoUrl(nom),
    };
  }

  async lireCreneaux(
    editionId: number,
  ): Promise<DonneesCreneaux & { jours: EntreeJour[] }> {
    const [
      jours,
      creneaux,
      activites,
      equipes,
      slots,
      nbPhases,
      matchsEnAttente,
    ] = await Promise.all([
      this.lireJours(editionId),
      this.prisma.creneauActivite.findMany({
        where: { editionId, ...AFFECTE },
        select: {
          id: true,
          activiteId: true,
          date: true,
          heureDebut: true,
          dureeMin: true,
          equipeId: true,
          equipeLabel: true,
        },
      }),
      this.prisma.activiteCatalogue.findMany({
        where: { editionId },
        select: { id: true, label: true },
      }),
      this.prisma.$queryRaw<EquipeRow[]>`
          SELECT ID, EQUIPE FROM ta_equipes
        `,
      this.prisma.planningMatchSlot.findMany({
        where: { editionId, resolu: true, equipeIdResolu: { not: null } },
        select: {
          libellePlaceholder: true,
          equipeIdResolu: true,
          equipeNomResolu: true,
        },
        orderBy: { id: 'asc' },
      }),
      this.prisma.formatPhase.count({ where: { editionId } }),
      this.lireMatchsEnAttente(editionId),
    ]);

    const nomParEquipeId = new Map(
      equipes.map((e) => [Number(e.ID), (e.EQUIPE ?? '').trim()]),
    );
    // D5 : un créneau en attente reprend l'équipe d'un slot de match résolu
    // qui porte exactement le même libellé placeholder.
    const resolutionParLibelle = new Map<
      string,
      { equipeId: number; nom: string }
    >();
    for (const s of slots) {
      const cle = cleLibelle(s.libellePlaceholder);
      if (resolutionParLibelle.has(cle) || s.equipeIdResolu == null) continue;
      resolutionParLibelle.set(cle, {
        equipeId: s.equipeIdResolu,
        nom:
          s.equipeNomResolu?.trim() ||
          nomParEquipeId.get(s.equipeIdResolu) ||
          s.libellePlaceholder,
      });
    }

    const legacy =
      creneaux.length === 0 && nbPhases === 0
        ? await this.lireLegacy(await this.lireMatchs())
        : null;

    return {
      jours,
      creneaux,
      activites: new Map(activites.map((a) => [a.id, a.label])),
      nomParEquipeId,
      resolutionParLibelle,
      legacy,
      matchsEnAttente,
    };
  }

  /**
   * Spec planning-repas-j2-conflits-phases-finales (R2) : plages des matchs
   * (hors surfaçage) dont une équipe n'est pas encore déterminée (EQUIPE_ID
   * nul, libellé placeholder). Durée majorante : `dureeMatchFinalMin` de
   * l'édition (ces matchs sont ceux des phases après la poule).
   */
  private async lireMatchsEnAttente(
    editionId: number,
  ): Promise<{ debut: Date; fin: Date }[]> {
    const [rows, edition] = await Promise.all([
      this.prisma.$queryRaw<MatchRow[]>`
        SELECT NUM_MATCH,
               DATE_FORMAT(DATEHEURE, '%Y-%m-%d %H:%i:%s') AS DATEHEURE_SQL
        FROM TA_MATCHS
        WHERE COALESCE(SURFACAGE, 0) = 0 AND DATEHEURE IS NOT NULL
          AND (EQUIPE_ID1 IS NULL OR EQUIPE_ID2 IS NULL)
      `,
      this.prisma.inscEdition.findUnique({
        where: { id: editionId },
        select: { dureeMatchFinalMin: true, dureeMatchPouleMin: true },
      }),
    ]);
    const dureeMin = Math.max(
      edition?.dureeMatchFinalMin ?? 0,
      edition?.dureeMatchPouleMin ?? 0,
    );
    if (dureeMin <= 0) return [];
    const out: { debut: Date; fin: Date }[] = [];
    for (const r of rows) {
      const debut = dateOuNull(r.DATEHEURE_SQL);
      if (debut) {
        out.push({ debut, fin: new Date(debut.getTime() + dureeMin * 60_000) });
      }
    }
    return out;
  }

  private lireJours(editionId: number): Promise<EntreeJour[]> {
    return this.prisma.inscEditionJour.findMany({
      where: { editionId },
      select: {
        id: true,
        numeroJour: true,
        date: true,
        heureDebut: true,
        heureFin: true,
        typeJournee: true,
      },
      orderBy: { numeroJour: 'asc' },
    });
  }

  /** TA_MATCHS hors SURFACAGE (DATEHEURE = heure murale de Paris). */
  private async lireMatchs(): Promise<EntreeStructure['matchs']> {
    const rows = await this.prisma.$queryRaw<MatchRow[]>`
      SELECT NUM_MATCH,
             DATE_FORMAT(DATEHEURE, '%Y-%m-%d %H:%i:%s') AS DATEHEURE_SQL
      FROM TA_MATCHS
      WHERE COALESCE(SURFACAGE, 0) = 0 AND DATEHEURE IS NOT NULL
    `;
    const out: EntreeStructure['matchs'] = [];
    for (const r of rows) {
      const dateHeure = dateOuNull(r.DATEHEURE_SQL);
      if (dateHeure) out.push({ numMatch: Number(r.NUM_MATCH), dateHeure });
    }
    return out;
  }

  /** Arch D4 : colonnes legacy 2026 de `ta_classement` (une équipe peut y avoir plusieurs lignes). */
  private async lireLegacy(
    matchs: EntreeStructure['matchs'],
  ): Promise<LegacyEntree> {
    const rows = await this.prisma.$queryRaw<LegacyRow[]>`
      SELECT e.ID, e.EQUIPE,
             DATE_FORMAT(MIN(c.REPAS_SAMEDI), '%Y-%m-%d %H:%i:%s') AS REPAS_SAMEDI,
             DATE_FORMAT(MIN(c.REPAS_DIMANCHE), '%Y-%m-%d %H:%i:%s') AS REPAS_DIMANCHE,
             DATE_FORMAT(MIN(c.REPAS_LUNDI), '%Y-%m-%d %H:%i:%s') AS REPAS_LUNDI,
             DATE_FORMAT(MIN(c.CHALLENGE_SAMEDI), '%Y-%m-%d %H:%i:%s') AS CHALLENGE_SAMEDI
      FROM ta_equipes e
      LEFT JOIN ta_classement c ON c.EQUIPE_ID = e.ID
      GROUP BY e.ID, e.EQUIPE
      ORDER BY e.ID
    `;
    return {
      matchs,
      equipes: rows.map((r) => ({
        id: Number(r.ID),
        nom: (r.EQUIPE ?? '').trim(),
        repas: [
          dateOuNull(r.REPAS_SAMEDI),
          dateOuNull(r.REPAS_DIMANCHE),
          dateOuNull(r.REPAS_LUNDI),
        ],
        challenge: dateOuNull(r.CHALLENGE_SAMEDI),
      })),
    };
  }
}
