import { Injectable } from '@nestjs/common';
import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import {
  EquipesDuMatch,
  MatchPreparationRepository,
} from '../../domain/repositories/match-preparation.repository';
import { TableDeMarquePrismaService } from './table-de-marque-prisma.service';

@Injectable()
export class PrismaMatchPreparationRepository implements MatchPreparationRepository {
  constructor(private readonly prisma: TableDeMarquePrismaService) {}

  async findByNumMatch(numMatch: number): Promise<MatchPreparation | null> {
    const row = await this.prisma.matchPreparation.findUnique({
      where: { numMatch },
    });
    return row ? this.toEntity(row) : null;
  }

  async upsert(prep: MatchPreparation): Promise<MatchPreparation> {
    const data = {
      equipe1AppeleeAt: prep.equipe1AppeleeAt,
      equipe2AppeleeAt: prep.equipe2AppeleeAt,
      feuillesVerifiees: prep.feuillesVerifiees,
      arbitresPresents: prep.arbitresPresents,
      updatedBy: prep.updatedBy,
    };
    const row = await this.prisma.matchPreparation.upsert({
      where: { numMatch: prep.numMatch },
      create: { numMatch: prep.numMatch, ...data },
      update: data,
    });
    return this.toEntity(row);
  }

  async findEquipesDuMatch(numMatch: number): Promise<EquipesDuMatch | null> {
    const row = await this.prisma.taMatch.findUnique({
      where: { numMatch },
      select: { equipeId1: true, equipeId2: true },
    });
    if (!row) return null;
    return {
      equipeId1: row.equipeId1 ?? null,
      equipeId2: row.equipeId2 ?? null,
    };
  }

  private toEntity(row: {
    numMatch: number;
    equipe1AppeleeAt: Date | null;
    equipe2AppeleeAt: Date | null;
    feuillesVerifiees: boolean;
    arbitresPresents: boolean;
    updatedBy: number | null;
    updatedAt: Date;
  }): MatchPreparation {
    return new MatchPreparation(
      row.numMatch,
      row.equipe1AppeleeAt,
      row.equipe2AppeleeAt,
      row.feuillesVerifiees,
      row.arbitresPresents,
      row.updatedBy,
      row.updatedAt,
    );
  }
}
