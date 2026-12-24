import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';
import {
  CreateMatchPenaliteParams,
  MatchPenaliteRepository,
  UpdateMatchPenaliteParams,
} from '../../domain/repositories/match-penalite.repository';
import { TableDeMarquePrismaService } from './table-de-marque-prisma.service';

type PenaliteRow = {
  id: number;
  numMatch: number;
  equipeId: number;
  joueurId: number;
  typePenaliteCode: string;
  dureeMinutes: number;
  dureeSecondes: number | null;
  tempsJeuDebut: number;
  createdAt: Date;
};

/**
 * Colonnes de durée (migration 20261122000000) : `duree_secondes` est la durée exacte ;
 * `duree_minutes` (héritée, NOT NULL) est écrite arrondie au supérieur. Une ligne antérieure
 * à la migration (`duree_secondes` NULL) est lue à `duree_minutes × 60`.
 */
export function colonnesDuree(dureeSecondes: number): {
  dureeSecondes: number;
  dureeMinutes: number;
} {
  return { dureeSecondes, dureeMinutes: Math.ceil(dureeSecondes / 60) };
}

export function lireDureeSecondes(
  row: Pick<PenaliteRow, 'dureeMinutes' | 'dureeSecondes'>,
): number {
  return row.dureeSecondes ?? row.dureeMinutes * 60;
}

@Injectable()
export class PrismaMatchPenaliteRepository implements MatchPenaliteRepository {
  /** Client partagé, ou transaction en cours (PrismaTransactionMatch). */
  constructor(
    @Inject(TableDeMarquePrismaService)
    private readonly prisma: Prisma.TransactionClient,
  ) {}

  async create(params: CreateMatchPenaliteParams): Promise<MatchPenalite> {
    const row = await this.prisma.matchPenalite.create({
      data: {
        numMatch: params.numMatch,
        equipeId: params.equipeId,
        joueurId: params.joueurId,
        typePenaliteCode: params.typePenaliteCode,
        ...colonnesDuree(params.dureeSecondes),
        tempsJeuDebut: params.tempsJeuDebut,
      },
    });
    return this.toEntity(row);
  }

  async update(
    id: number,
    params: UpdateMatchPenaliteParams,
  ): Promise<MatchPenalite> {
    const row = await this.prisma.matchPenalite.update({
      where: { id },
      data: {
        equipeId: params.equipeId,
        joueurId: params.joueurId,
        typePenaliteCode: params.typePenaliteCode,
        ...colonnesDuree(params.dureeSecondes),
        tempsJeuDebut: params.tempsJeuDebut,
      },
    });
    return this.toEntity(row);
  }

  async delete(id: number): Promise<void> {
    await this.prisma.matchPenalite.delete({ where: { id } });
  }

  async findById(id: number): Promise<MatchPenalite | null> {
    const row = await this.prisma.matchPenalite.findUnique({ where: { id } });
    return row ? this.toEntity(row) : null;
  }

  async findByNumMatch(numMatch: number): Promise<MatchPenalite[]> {
    const rows = await this.prisma.matchPenalite.findMany({
      where: { numMatch },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.toEntity(r));
  }

  private toEntity(row: PenaliteRow): MatchPenalite {
    return new MatchPenalite(
      row.id,
      row.numMatch,
      row.equipeId,
      row.joueurId,
      row.typePenaliteCode,
      lireDureeSecondes(row),
      row.tempsJeuDebut,
      row.createdAt,
    );
  }
}
