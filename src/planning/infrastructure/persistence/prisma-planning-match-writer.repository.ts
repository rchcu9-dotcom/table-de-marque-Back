import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizeKey } from '@/infrastructure/persistence/mysql/mysql-utils';
import { formatParisSqlDateTime } from '@/infrastructure/persistence/mysql/date-paris.utils';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import { PlacementCote } from '../../domain/entities/planning-match-slot.entity';
import {
  EquipesMatch,
  PlanningMatchWriter,
} from '../../domain/repositories/planning-match-writer.repository';
import { parsePoulePlaceholder } from '../../application/services/placeholder-ref.parser';
import { PlanningSlotRole } from '../../domain/entities/planning-match-slot.entity';
import { PlanningPrismaService } from './planning-prisma.service';

type SourceMatch = { numMatch: number; role: PlanningSlotRole };

/**
 * Seule porte d'écriture sur TA_MATCHS de tout le repo (D11, décision
 * journalisée dans decisions.json). Raw SQL volontaire : le modèle Prisma
 * TaMatch et son repository (MySqlMatchRepository) restent strictement
 * lecture seule pour tous les autres usages de l'application — cette classe
 * n'est appelée que par ConfirmerPlanningUseCase (création), par
 * PlanningPlaceholderResolverService (résolution ultérieure) et par la
 * transaction de validation / réouverture d'un résultat (ADR-007 : score,
 * ETAT, dé-résolution d'un côté).
 */
@Injectable()
export class PrismaPlanningMatchWriter implements PlanningMatchWriter {
  constructor(private readonly prisma: PlanningPrismaService) {}

  async ecrireMatchs(
    matches: MatchGenere[],
    equipeIdByRef: Map<string, number>,
    editionId: number,
    surfacages: SurfacageGenere[] = [],
  ): Promise<number> {
    let count = 0;
    // Ref -> match source + rôle (VAINQUEUR/PERDANT) — seul moyen de relier
    // plus tard un PlanningMatchSlot.numMatchSource à ce match, cette info
    // n'existant qu'en mémoire pendant la génération (cf.
    // MatchGenere.refVainqueurProduit / refPerdantProduit, ce dernier
    // n'étant renseigné que pour un Groupe MATCH_UNIQUE avec un lien LIE sur
    // son rang 2 — tableau haute/basse).
    const sourceByRef = new Map<string, SourceMatch>();
    for (const match of matches) {
      if (match.refVainqueurProduit) {
        sourceByRef.set(match.refVainqueurProduit, {
          numMatch: match.numMatch,
          role: 'VAINQUEUR',
        });
      }
      if (match.refPerdantProduit) {
        sourceByRef.set(match.refPerdantProduit, {
          numMatch: match.numMatch,
          role: 'PERDANT',
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      for (const match of matches) {
        // Refs non résolues (matchs J2/J3 à identité placeholder — "1er Poule A", etc.) :
        // EQUIPE_ID reste NULL, EQUIPE1/2 porte le libellé. Comportement déjà existant et
        // supporté par MySqlMatchRepository côté lecture (buildTeamLogoUrl retombe sur le nom).
        const equipeId1 = equipeIdByRef.get(match.equipe1Ref) ?? null;
        const equipeId2 = equipeIdByRef.get(match.equipe2Ref) ?? null;
        // DATEHEURE est naïf, en heure de Paris (convention de tous les lecteurs,
        // cf. parseParisSqlDateTime) : un Date brut serait sérialisé en UTC (-2h l'été).

        await tx.$executeRaw`
          INSERT INTO TA_MATCHS
            (NUM_MATCH, MATCH_CASE, EQUIPE1, EQUIPE2, EQUIPE_ID1, EQUIPE_ID2,
             SCORE1, SCORE2, ETAT, DATEHEURE, SURFACAGE, ECART, NB_PHOTOS)
          VALUES
            (${match.numMatch}, ${match.matchCase}, ${match.equipe1Nom}, ${match.equipe2Nom},
             ${equipeId1}, ${equipeId2}, NULL, NULL, '', ${formatParisSqlDateTime(match.dateHeure)}, 0, '', 0)
          ON DUPLICATE KEY UPDATE
            MATCH_CASE = VALUES(MATCH_CASE),
            EQUIPE1 = VALUES(EQUIPE1),
            EQUIPE2 = VALUES(EQUIPE2),
            EQUIPE_ID1 = VALUES(EQUIPE_ID1),
            EQUIPE_ID2 = VALUES(EQUIPE_ID2),
            DATEHEURE = VALUES(DATEHEURE),
            SURFACAGE = VALUES(SURFACAGE)
        `;
        // SURFACAGE remis à 0 à la reconfirmation : un numéro qui portait un
        // surfaçage et devient un match ne doit pas rester masqué du site.
        count += 1;

        // Slots de placeholder (spec "lors-du-déroulement-live..." §2) : un
        // côté non résolu à la confirmation devient une ligne planning_match_slots,
        // dans la même transaction que l'écriture du match qui la porte.
        await this.creerSlotSiPlaceholder(
          tx,
          editionId,
          match.numMatch,
          1,
          match.equipe1Ref,
          match.equipe1Nom,
          equipeId1,
          sourceByRef,
        );
        await this.creerSlotSiPlaceholder(
          tx,
          editionId,
          match.numMatch,
          2,
          match.equipe2Ref,
          match.equipe2Nom,
          equipeId2,
          sourceByRef,
        );
      }

      // Surfaçages (O11), convention 2026 : numéro pris dans la séquence 5v5,
      // MATCH_CASE -1, EQUIPE1 'SURFACAGE', aucune équipe, SURFACAGE = 1. Les
      // lecteurs (site public, classement, vérification) filtrent déjà ces
      // lignes ; l'agenda de la table de marque les affiche. Aucun slot.
      for (const surfacage of surfacages) {
        await tx.$executeRaw`
          INSERT INTO TA_MATCHS
            (NUM_MATCH, MATCH_CASE, EQUIPE1, EQUIPE2, EQUIPE_ID1, EQUIPE_ID2,
             SCORE1, SCORE2, ETAT, DATEHEURE, SURFACAGE, ECART, NB_PHOTOS)
          VALUES
            (${surfacage.numMatch}, -1, 'SURFACAGE', '', NULL, NULL,
             NULL, NULL, '', ${formatParisSqlDateTime(surfacage.debut)}, 1, '', 0)
          ON DUPLICATE KEY UPDATE
            MATCH_CASE = VALUES(MATCH_CASE),
            EQUIPE1 = VALUES(EQUIPE1),
            EQUIPE2 = VALUES(EQUIPE2),
            EQUIPE_ID1 = VALUES(EQUIPE_ID1),
            EQUIPE_ID2 = VALUES(EQUIPE_ID2),
            DATEHEURE = VALUES(DATEHEURE),
            SURFACAGE = VALUES(SURFACAGE)
        `;
        // Reconfirmation : si ce numéro portait un match, ses slots de
        // placeholder n'ont plus d'objet.
        await tx.planningMatchSlot.deleteMany({
          where: { numMatch: surfacage.numMatch },
        });
      }

      await this.ecrireRattachements(tx, matches, editionId);
    });
    return count;
  }

  /**
   * Rattachement match ↔ groupe (ADR-008, spec tournoi-5v5-selon-formule-sportive) :
   * remplacé en entier pour l'édition, dans la transaction de confirmation.
   * `phase_id` est relu dans `format_groupes` ; un groupe introuvable est ignoré.
   * Volontairement non tolérant à l'absence de la table : la confirmation échoue.
   */
  private async ecrireRattachements(
    tx: Parameters<Parameters<PlanningPrismaService['$transaction']>[0]>[0],
    matches: MatchGenere[],
    editionId: number,
  ): Promise<void> {
    await tx.planningMatchGroupe.deleteMany({ where: { editionId } });
    const groupeIds = [
      ...new Set(
        matches.map((m) => m.groupeId).filter((id): id is number => id != null),
      ),
    ];
    if (groupeIds.length === 0) return;
    const groupes = await tx.formatGroupe.findMany({
      where: { id: { in: groupeIds } },
      select: { id: true, phaseId: true },
    });
    const phaseParGroupe = new Map(groupes.map((g) => [g.id, g.phaseId]));
    const vus = new Set<number>();
    const data: {
      editionId: number;
      numMatch: number;
      groupeId: number;
      phaseId: number;
      codePoule: string | null;
    }[] = [];
    for (const m of matches) {
      if (m.groupeId == null || vus.has(m.numMatch)) continue;
      const phaseId = phaseParGroupe.get(m.groupeId);
      if (phaseId == null) continue;
      vus.add(m.numMatch);
      data.push({
        editionId,
        numMatch: m.numMatch,
        groupeId: m.groupeId,
        phaseId,
        codePoule: m.poule ? m.poule.slice(0, 4) : null,
      });
    }
    if (data.length > 0) {
      await tx.planningMatchGroupe.createMany({ data });
    }
  }

  private async creerSlotSiPlaceholder(
    tx: Parameters<Parameters<PlanningPrismaService['$transaction']>[0]>[0],
    editionId: number,
    numMatch: number,
    cote: PlacementCote,
    ref: string,
    libellePlaceholder: string,
    equipeIdResolu: number | null,
    sourceByRef: Map<string, SourceMatch>,
  ): Promise<void> {
    if (equipeIdResolu != null) return; // côté déjà résolu, pas de slot nécessaire

    const poule = parsePoulePlaceholder(ref);
    const source = sourceByRef.get(ref);

    await tx.planningMatchSlot.upsert({
      where: { numMatch_cote: { numMatch, cote } },
      update: {},
      create: {
        editionId,
        numMatch,
        cote,
        ref,
        libellePlaceholder,
        numMatchSource: source?.numMatch ?? null,
        pouleCode: poule?.pouleCode ?? null,
        rangPoule: poule?.rangPoule ?? null,
        role: source?.role ?? 'VAINQUEUR',
      },
    });
  }

  async resoudreSlot(
    numMatch: number,
    cote: PlacementCote,
    equipeId: number,
    equipeNom: string,
  ): Promise<void> {
    if (cote === 1) {
      await this.prisma.$executeRaw`
        UPDATE TA_MATCHS SET EQUIPE_ID1 = ${equipeId}, EQUIPE1 = ${equipeNom}
        WHERE NUM_MATCH = ${numMatch}
      `;
    } else {
      await this.prisma.$executeRaw`
        UPDATE TA_MATCHS SET EQUIPE_ID2 = ${equipeId}, EQUIPE2 = ${equipeNom}
        WHERE NUM_MATCH = ${numMatch}
      `;
    }
  }

  async ecrireResultat(
    numMatch: number,
    score1: number,
    score2: number,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    // ETAT 'x' = terminé (MatchEnrichmentService.mapStatus) ; ECART est une chaîne NOT NULL.
    const ecart = String(Math.abs(score1 - score2));
    await (tx ?? this.prisma).$executeRaw`
      UPDATE TA_MATCHS SET SCORE1 = ${score1}, SCORE2 = ${score2}, ECART = ${ecart}, ETAT = 'x'
      WHERE NUM_MATCH = ${numMatch}
    `;
  }

  async effacerResultat(
    numMatch: number,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    // Mêmes valeurs qu'un match planifié écrit par ecrireMatchs.
    await (tx ?? this.prisma).$executeRaw`
      UPDATE TA_MATCHS SET SCORE1 = NULL, SCORE2 = NULL, ECART = '', ETAT = ''
      WHERE NUM_MATCH = ${numMatch}
    `;
  }

  async annulerSlot(
    numMatch: number,
    cote: PlacementCote,
    libellePlaceholder: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    if (cote === 1) {
      await client.$executeRaw`
        UPDATE TA_MATCHS SET EQUIPE_ID1 = NULL, EQUIPE1 = ${libellePlaceholder}
        WHERE NUM_MATCH = ${numMatch}
      `;
    } else {
      await client.$executeRaw`
        UPDATE TA_MATCHS SET EQUIPE_ID2 = NULL, EQUIPE2 = ${libellePlaceholder}
        WHERE NUM_MATCH = ${numMatch}
      `;
    }
  }

  async trouverEquipesMatch(numMatch: number): Promise<EquipesMatch | null> {
    const match = await this.prisma.taMatch.findUnique({
      where: { numMatch },
      select: {
        equipeId1: true,
        equipeId2: true,
        equipe1: true,
        equipe2: true,
      },
    });
    if (!match) return null;
    return {
      equipeId1: match.equipeId1,
      equipeId2: match.equipeId2,
      equipe1Nom: match.equipe1,
      equipe2Nom: match.equipe2,
    };
  }

  async trouverEquipeIdParNom(nom: string): Promise<number | null> {
    const cible = normalizeKey(nom);
    const equipes = await this.prisma.taEquipe.findMany({
      select: { id: true, equipe: true },
    });
    const trouvee = equipes.find((e) => normalizeKey(e.equipe) === cible);
    return trouvee?.id ?? null;
  }

  async trouverEquipeNomParId(equipeId: number): Promise<string | null> {
    const equipe = await this.prisma.taEquipe.findUnique({
      where: { id: equipeId },
      select: { equipe: true },
    });
    return equipe?.equipe ?? null;
  }
}
