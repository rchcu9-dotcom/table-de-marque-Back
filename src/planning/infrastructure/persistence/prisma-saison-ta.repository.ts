import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PlanningPrismaService } from './planning-prisma.service';
import {
  BasculeConcurrenteError,
  SaisonTaRepository,
} from '../../domain/repositories/saison-ta.repository';
import { PlageEdition } from '../../domain/saison/plage-edition';
import { StatsMatchsTa } from '../../domain/saison/diagnostic-saison';
import { TableComplement, TableDump } from '../../domain/saison/dump-ta';
import {
  LigneTaEquipe,
  PlanSynchro,
} from '../../domain/saison/synchro-equipes';
import {
  LigneTaJoueur,
  PlanSynchroJoueurs,
  TA_JOUEUR_PERFS_VIDES,
  aPerformances,
} from '../../domain/saison/synchro-joueurs';
import { VolumesEquipes } from '../../domain/saison/bascule-saison.entity';

const OPTIONS_TX = { timeout: 60_000, maxWait: 10_000 };

const nombre = (v: unknown): number =>
  typeof v === 'number' || typeof v === 'bigint' || typeof v === 'string'
    ? Number(v)
    : 0;

type Auteur = { utilisateurId: number | null; auteurEmail: string | null };

@Injectable()
export class PrismaSaisonTaRepository extends SaisonTaRepository {
  constructor(private readonly prisma: PlanningPrismaService) {
    super();
  }

  async statsMatchs(plage: PlageEdition): Promise<StatsMatchsTa> {
    // DATEHEURE est naïf : comparaison SQL directe avec des chaînes 'YYYY-MM-DD HH:MM:SS' (B2).
    const [row] = await this.prisma.$queryRaw<
      {
        total: unknown;
        hors: unknown;
        premiere: string | null;
        derniere: string | null;
      }[]
    >`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN DATEHEURE < ${plage.debut} OR DATEHEURE >= ${plage.finExclue} THEN 1 ELSE 0 END) AS hors,
             DATE_FORMAT(MIN(CASE WHEN DATEHEURE < ${plage.debut} OR DATEHEURE >= ${plage.finExclue} THEN DATEHEURE END), '%Y-%m-%d %H:%i:%s') AS premiere,
             DATE_FORMAT(MAX(CASE WHEN DATEHEURE < ${plage.debut} OR DATEHEURE >= ${plage.finExclue} THEN DATEHEURE END), '%Y-%m-%d %H:%i:%s') AS derniere
        FROM TA_MATCHS
    `;
    return {
      total: nombre(row?.total),
      horsPlage: nombre(row?.hors),
      premiere: row?.premiere ?? null,
      derniere: row?.derniere ?? null,
    };
  }

  async compteurs(): Promise<Record<TableDump, number>> {
    const p = this.prisma;
    const [
      taMatchs,
      taEquipes,
      taClassement,
      taJoueurs,
      taConfiguration,
      slots,
      live,
      buts,
      penalites,
      preparations,
      evenements,
    ] = await Promise.all([
      p.taMatch.count(),
      p.taEquipe.count(),
      p.taClassement.count(),
      p.taJoueur.count(),
      p.taConfiguration.count(),
      p.planningMatchSlot.count(),
      p.matchLive.count(),
      p.matchBut.count(),
      p.matchPenalite.count(),
      p.matchPreparation.count(),
      p.matchEvenement.count(),
    ]);
    return {
      TA_MATCHS: taMatchs,
      ta_equipes: taEquipes,
      ta_classement: taClassement,
      ta_joueurs: taJoueurs,
      ta_configuration: taConfiguration,
      planning_match_slots: slots,
      match_live: live,
      match_but: buts,
      match_penalite: penalites,
      match_preparation: preparations,
      match_evenements: evenements,
    };
  }

  async lireComplements(): Promise<Record<TableComplement, unknown[]>> {
    const p = this.prisma;
    const [slots, live, buts, penalites, preparations, evenements] =
      await Promise.all([
        p.planningMatchSlot.findMany({ orderBy: { id: 'asc' } }),
        p.matchLive.findMany({ orderBy: { numMatch: 'asc' } }),
        p.matchBut.findMany({ orderBy: { id: 'asc' } }),
        p.matchPenalite.findMany({ orderBy: { id: 'asc' } }),
        p.matchPreparation.findMany({ orderBy: { numMatch: 'asc' } }),
        p.matchEvenement.findMany({ orderBy: { id: 'asc' } }),
      ]);
    return {
      planning_match_slots: slots,
      match_live: live,
      match_but: buts,
      match_penalite: penalites,
      match_preparation: preparations,
      match_evenements: evenements,
    };
  }

  async purger(
    basculeId: number,
    auteur: Auteur,
  ): Promise<Record<string, number>> {
    return this.prisma.$transaction(async (tx) => {
      const maj = await tx.planningBasculeSaison.updateMany({
        where: { id: basculeId, statut: 'DUMP_OK' },
        data: { statut: 'PURGEE', purgeAt: new Date(), ...auteur },
      });
      if (maj.count !== 1) {
        throw new BasculeConcurrenteError(
          `La bascule ${basculeId} n'est plus à l'étape « dump réalisé » : purge déjà faite ou bascule abandonnée`,
        );
      }
      // Ordre : enfants de match_live d'abord (FK), puis le reste.
      const volumes: Record<string, number> = {
        match_but: (await tx.matchBut.deleteMany({})).count,
        match_penalite: (await tx.matchPenalite.deleteMany({})).count,
        match_live: (await tx.matchLive.deleteMany({})).count,
        match_preparation: (await tx.matchPreparation.deleteMany({})).count,
        // DELETE et non TRUNCATE : les id (curseur de l'API) ne repartent pas de 1 (ADR-009).
        match_evenements: (await tx.matchEvenement.deleteMany({})).count,
        // Unicité (num_match, cote) globale : toutes éditions (B7).
        planning_match_slots: (await tx.planningMatchSlot.deleteMany({})).count,
        TA_MATCHS: (await tx.taMatch.deleteMany({})).count,
        ta_classement: (await tx.taClassement.deleteMany({})).count,
        ta_joueurs: (await tx.taJoueur.deleteMany({})).count,
      };
      await tx.planningBasculeSaison.update({
        where: { id: basculeId },
        data: { volumesPurges: volumes },
      });
      return volumes;
    }, OPTIONS_TX);
  }

  async listerEquipes(): Promise<LigneTaEquipe[]> {
    const rows = await this.prisma.taEquipe.findMany({
      select: { id: true, equipe: true, equipeRefId: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      equipe: r.equipe,
      equipeRefId: r.equipeRefId,
    }));
  }

  async idsEquipesReferencees(): Promise<Set<number>> {
    const rows = await this.prisma.taMatch.findMany({
      select: { equipeId1: true, equipeId2: true },
    });
    const ids = new Set<number>();
    for (const r of rows) {
      if (r.equipeId1 != null) ids.add(r.equipeId1);
      if (r.equipeId2 != null) ids.add(r.equipeId2);
    }
    return ids;
  }

  async listerJoueurs(): Promise<LigneTaJoueur[]> {
    const rows = await this.prisma.taJoueur.findMany({
      select: {
        id: true,
        equipeId: true,
        numero: true,
        position: true,
        nom: true,
        prenom: true,
        timeSlalom: true,
        nbPortes: true,
        timeVitesse: true,
        timeTotal: true,
        tir1: true,
        tir2: true,
        tir3: true,
        gardienNbBut: true,
        gardienTimeAtelier: true,
        gardienTimeVitesse: true,
        gardienTimeTotal: true,
        qf: true,
        df: true,
        f: true,
        v: true,
        gardienDf: true,
        gardienF: true,
        gardienV: true,
      },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      equipeId: r.equipeId,
      numero: r.numero,
      position: r.position,
      nom: r.nom,
      prenom: r.prenom,
      aPerformances: aPerformances(r),
    }));
  }

  async appliquerSynchro(
    plan: PlanSynchro,
    planJoueurs: PlanSynchroJoueurs,
    journal: {
      basculeId: number;
      volumes: VolumesEquipes;
      auteur: Auteur;
    } | null,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      if (journal) {
        const maj = await tx.planningBasculeSaison.updateMany({
          where: {
            id: journal.basculeId,
            statut: { in: ['PURGEE', 'EQUIPES_SYNCHRONISEES'] },
          },
          data: {
            statut: 'EQUIPES_SYNCHRONISEES',
            synchroAt: new Date(),
            volumesEquipes: journal.volumes as unknown as Prisma.InputJsonValue,
            ...journal.auteur,
          },
        });
        if (maj.count !== 1) {
          throw new BasculeConcurrenteError(
            `La bascule ${journal.basculeId} n'est pas à l'étape de synchronisation des équipes`,
          );
        }
      }
      // Joueurs d'abord (pas de FK, ordre lisible) : J1, J6.
      if (planJoueurs.supprimer.length > 0) {
        await tx.taJoueur.deleteMany({
          where: { id: { in: planJoueurs.supprimer } },
        });
      }
      if (plan.supprimer.length > 0) {
        await tx.taEquipe.deleteMany({ where: { id: { in: plan.supprimer } } });
      }
      for (const m of plan.mettreAJour) {
        await tx.taEquipe.update({
          where: { id: m.id },
          data: { equipe: m.equipe, equipeRefId: m.equipeRefId },
        });
      }
      for (const c of plan.creer) {
        await tx.taEquipe.create({
          data: {
            id: c.id,
            equipe: c.equipe,
            image: c.image || null,
            couleurFont: '000000',
            couleurBack: 'ffffff',
            equipeRefId: c.equipeRefId,
          },
        });
      }
      // Identité seulement : les performances ne sont jamais écrites (J4).
      for (const m of planJoueurs.mettreAJour) {
        await tx.taJoueur.update({
          where: { id: m.id },
          data: {
            numero: m.numero,
            position: m.position,
            nom: m.nom,
            prenom: m.prenom,
          },
        });
      }
      if (planJoueurs.creer.length > 0) {
        await tx.taJoueur.createMany({
          data: planJoueurs.creer.map((c) => ({
            id: c.id,
            equipeId: c.equipeId,
            numero: c.numero,
            position: c.position,
            nom: c.nom,
            prenom: c.prenom,
            ...TA_JOUEUR_PERFS_VIDES,
          })),
        });
      }
    }, OPTIONS_TX);
  }
}
