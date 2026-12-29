import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  ActionV1,
  JournalEvenements,
  NouvelEvenement,
  Precision,
  StatutEnvoi,
} from '../domain/evenement-match';
import {
  calculerHeureReelle,
  construireSegments,
  PointChrono,
} from '../domain/heure-reelle';
import { lireConfigEvenements } from './evenements.config';

type Horodatage = {
  survenuAt: Date;
  precision: Precision;
  tempsJeuSecondes: number | null;
};

/**
 * Journal lié à une transaction (ADR-009). `enregistrer` doit être la DERNIÈRE écriture de
 * la transaction : le délai entre l'attribution de l'id et le commit doit rester très
 * inférieur au retard de lecture de l'API (2 s).
 */
@Injectable()
export class JournalEvenementsFactory {
  sur(tx: Prisma.TransactionClient): JournalEvenements {
    return { enregistrer: (evenement) => this.enregistrer(tx, evenement) };
  }

  private async enregistrer(
    tx: Prisma.TransactionClient,
    e: NouvelEvenement,
  ): Promise<void> {
    const action = await this.construireAction(tx, e);
    const points =
      'survenuAt' in e ? [] : await this.lireChrono(tx, e.numMatch);
    const enregistreAt = new Date();
    const heure = this.dater(e, points, enregistreAt);
    const statut: StatutEnvoi | null = lireConfigEvenements().webhook
      ? 'EN_ATTENTE'
      : null;

    await tx.matchEvenement.create({
      data: {
        numMatch: e.numMatch,
        type: e.type,
        survenuAt: heure.survenuAt,
        precisionHeure: heure.precision,
        enregistreAt,
        tempsJeuSecondes: heure.tempsJeuSecondes,
        score1: e.score.equipe1,
        score2: e.score.equipe2,
        actionJson: action ? JSON.stringify(action) : null,
        envoiStatut: statut,
        envoiProchaineAt: statut ? enregistreAt : null,
      },
    });
  }

  private dater(
    e: NouvelEvenement,
    points: PointChrono[],
    enregistreAt: Date,
  ): Horodatage {
    if ('survenuAt' in e) {
      return {
        survenuAt: e.survenuAt,
        precision: 'DIRECT',
        tempsJeuSecondes: e.tempsJeuSecondes,
      };
    }
    const { tempsJeuSecondes } = 'but' in e ? e.but : e.penalite;
    return {
      ...calculerHeureReelle(
        construireSegments(points, enregistreAt),
        tempsJeuSecondes,
        enregistreAt,
      ),
      tempsJeuSecondes,
    };
  }

  private async lireChrono(
    tx: Prisma.TransactionClient,
    numMatch: number,
  ): Promise<PointChrono[]> {
    const lignes = await tx.matchEvenement.findMany({
      where: { numMatch, type: { in: ['CHRONO_DEMARRE', 'CHRONO_ARRETE'] } },
      orderBy: { id: 'asc' },
      select: { type: true, survenuAt: true, tempsJeuSecondes: true },
    });
    return lignes.map((l) => ({
      type: l.type as PointChrono['type'],
      survenuAt: l.survenuAt,
      tempsJeuSecondes: l.tempsJeuSecondes ?? 0,
    }));
  }

  /** Les numéros de maillot sont figés ici : l'effectif peut changer ensuite. */
  private async construireAction(
    tx: Prisma.TransactionClient,
    e: NouvelEvenement,
  ): Promise<ActionV1 | null> {
    if ('but' in e) {
      const { id, equipeId, buteurId, assistIds } = e.but;
      const numeros = await this.lireNumeros(tx, [buteurId, ...assistIds]);
      return {
        ref: `but:${id}`,
        equipeId,
        numeroJoueur: numeros.get(buteurId) ?? null,
        numerosAssists: assistIds
          .map((a) => numeros.get(a))
          .filter((n) => n !== undefined),
      };
    }
    if ('penalite' in e) {
      const p = e.penalite;
      const numeros = await this.lireNumeros(tx, [p.joueurId]);
      return {
        ref: `penalite:${p.id}`,
        equipeId: p.equipeId,
        numeroJoueur: numeros.get(p.joueurId) ?? null,
        typePenaliteCode: p.typePenaliteCode,
        dureeSecondes: p.dureeSecondes,
      };
    }
    return null;
  }

  private async lireNumeros(
    tx: Prisma.TransactionClient,
    ids: number[],
  ): Promise<Map<number, number>> {
    const joueurs = await tx.inscJoueurDossier.findMany({
      where: { id: { in: ids } },
      select: { id: true, numero: true },
    });
    return new Map(joueurs.map((j) => [j.id, j.numero]));
  }
}
