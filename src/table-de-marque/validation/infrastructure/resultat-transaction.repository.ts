import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { EnvoiWebhookService } from '@/evenements/application/envoi-webhook.service';
import { JournalEvenementsFactory } from '@/evenements/infrastructure/journal-evenements.factory';
import { PlanningPrismaService } from '@/planning/infrastructure/persistence/planning-prisma.service';
import {
  PLANNING_MATCH_WRITER,
  PlanningMatchWriter,
} from '@/planning/domain/repositories/planning-match-writer.repository';
import {
  PLANNING_MATCH_SLOT_REPOSITORY,
  PlanningMatchSlotRepository,
} from '@/planning/domain/repositories/planning-match-slot.repository';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { AuditVue } from '../domain/resultat-match';

export type ValiderCommande = {
  numMatch: number;
  initiales: string;
  vainqueurTabEquipeId: number | null;
  utilisateurId: number | null;
};

export type RouvrirCommande = {
  numMatch: number;
  motif: string;
  utilisateurId: number | null;
  /** Places à dé-résoudre (résolues automatiquement, dépendantes du résultat). */
  slots: PlanningMatchSlot[];
};

/**
 * Écritures atomiques de la validation et de la réouverture (ADR-007). Une seule
 * transaction Prisma : match_live (garde sur l'état courant contre une double action
 * depuis deux postes), match_live_audit, TA_MATCHS via PlanningMatchWriter (D11) et,
 * à la réouverture, planning_match_slots, puis l'événement du journal (ADR-009). PlanningPrismaService est l'alias du
 * PrismaService partagé par tous les modules (même client que la table de marque).
 */
@Injectable()
export class ResultatTransactionRepository {
  constructor(
    private readonly prisma: PlanningPrismaService,
    @Inject(PLANNING_MATCH_WRITER)
    private readonly matchWriter: PlanningMatchWriter,
    @Inject(PLANNING_MATCH_SLOT_REPOSITORY)
    private readonly slotRepo: PlanningMatchSlotRepository,
    private readonly journal: JournalEvenementsFactory,
    private readonly envoi: EnvoiWebhookService,
  ) {}

  /** TERMINE → VALIDE. Les scores écrits sont ceux du journal (score*_cache), relus ici. */
  async valider(cmd: ValiderCommande): Promise<void> {
    const survenuAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const maj = await tx.matchLive.updateMany({
        where: { numMatch: cmd.numMatch, etat: 'TERMINE' },
        data: {
          etat: 'VALIDE',
          valideParInitiales: cmd.initiales,
          valideAt: survenuAt,
          vainqueurTabEquipeId: cmd.vainqueurTabEquipeId,
        },
      });
      if (maj.count !== 1) {
        throw new ConflictException(
          `Le match ${cmd.numMatch} n'est plus à l'état TERMINE (déjà validé depuis un autre poste ?).`,
        );
      }
      const live = await tx.matchLive.findUniqueOrThrow({
        where: { numMatch: cmd.numMatch },
        select: { score1Cache: true, score2Cache: true },
      });
      await tx.matchLiveAudit.create({
        data: {
          numMatch: cmd.numMatch,
          action: 'VALIDER',
          utilisateurId: cmd.utilisateurId,
          initiales: cmd.initiales,
          score1: live.score1Cache,
          score2: live.score2Cache,
          vainqueurTabEquipeId: cmd.vainqueurTabEquipeId,
        },
      });
      await this.matchWriter.ecrireResultat(
        cmd.numMatch,
        live.score1Cache,
        live.score2Cache,
        tx,
      );
      await this.journal.sur(tx).enregistrer({
        type: 'RESULTAT_VALIDE',
        numMatch: cmd.numMatch,
        survenuAt,
        tempsJeuSecondes: null,
        score: { equipe1: live.score1Cache, equipe2: live.score2Cache },
      });
    });
    this.envoi.declencher();
  }

  /** VALIDE → TERMINE, résultat retiré de TA_MATCHS, places dépendantes remises en attente. */
  async rouvrir(cmd: RouvrirCommande): Promise<void> {
    const survenuAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const live = await tx.matchLive.findUnique({
        where: { numMatch: cmd.numMatch },
        select: {
          score1Cache: true,
          score2Cache: true,
          vainqueurTabEquipeId: true,
        },
      });
      const maj = await tx.matchLive.updateMany({
        where: { numMatch: cmd.numMatch, etat: 'VALIDE' },
        data: {
          etat: 'TERMINE',
          valideParInitiales: null,
          valideAt: null,
          vainqueurTabEquipeId: null,
        },
      });
      if (maj.count !== 1 || !live) {
        throw new ConflictException(
          `Le match ${cmd.numMatch} n'est plus à l'état VALIDE (déjà rouvert depuis un autre poste ?).`,
        );
      }
      await tx.matchLiveAudit.create({
        data: {
          numMatch: cmd.numMatch,
          action: 'ROUVRIR',
          utilisateurId: cmd.utilisateurId,
          motif: cmd.motif,
          score1: live.score1Cache,
          score2: live.score2Cache,
          vainqueurTabEquipeId: live.vainqueurTabEquipeId,
        },
      });
      await this.matchWriter.effacerResultat(cmd.numMatch, tx);
      for (const slot of cmd.slots) {
        await this.matchWriter.annulerSlot(
          slot.numMatch,
          slot.cote,
          slot.libellePlaceholder,
          tx,
        );
        await this.slotRepo.marquerNonResolu(slot.id, tx);
      }
      await this.journal.sur(tx).enregistrer({
        type: 'RESULTAT_ROUVERT',
        numMatch: cmd.numMatch,
        survenuAt,
        tempsJeuSecondes: null,
        score: { equipe1: live.score1Cache, equipe2: live.score2Cache },
      });
    });
    this.envoi.declencher();
  }

  /** Dernières entrées du journal d'audit (les plus récentes d'abord). */
  async audit(numMatch: number, limite = 5): Promise<AuditVue[]> {
    const rows = await this.prisma.matchLiveAudit.findMany({
      where: { numMatch },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limite,
    });
    return rows.map((r) => ({
      action: r.action,
      initiales: r.initiales,
      motif: r.motif,
      score1: r.score1,
      score2: r.score2,
      vainqueurTabEquipeId: r.vainqueurTabEquipeId,
      createdAt: r.createdAt,
    }));
  }
}
