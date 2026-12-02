import { Injectable } from '@nestjs/common';
import { MatchTypePenalite } from '../../domain/entities/match-type-penalite.entity';
import { MatchTypePenaliteRepository } from '../../domain/repositories/match-type-penalite.repository';
import { TableDeMarquePrismaService } from './table-de-marque-prisma.service';

type TypeRow = {
  code: string;
  libelle: string;
  dureeMinutesDefaut: number;
  actif: boolean;
};

@Injectable()
export class PrismaMatchTypePenaliteRepository implements MatchTypePenaliteRepository {
  constructor(private readonly prisma: TableDeMarquePrismaService) {}

  async findAll(): Promise<MatchTypePenalite[]> {
    return this.findAllPourEdition(null);
  }

  async findByCode(code: string): Promise<MatchTypePenalite | null> {
    const row = await this.prisma.matchTypePenalite.findUnique({
      where: { code },
    });
    if (!row) return null;
    return this.toEntity(row, undefined);
  }

  async findAllPourEdition(
    editionId: number | null,
  ): Promise<MatchTypePenalite[]> {
    const [rows, reglages] = await Promise.all([
      this.prisma.matchTypePenalite.findMany({
        where: { actif: true },
        orderBy: { dureeMinutesDefaut: 'asc' },
      }),
      editionId === null
        ? Promise.resolve(
            [] as { typePenaliteCode: string; dureeSecondes: number }[],
          )
        : this.prisma.matchTypePenaliteEdition.findMany({
            where: { editionId },
            select: { typePenaliteCode: true, dureeSecondes: true },
          }),
    ]);
    const parCode = new Map<string, number>(
      reglages.map((r) => [r.typePenaliteCode, r.dureeSecondes]),
    );
    return rows.map((r) => this.toEntity(r, parCode.get(r.code)));
  }

  private toEntity(
    row: TypeRow,
    dureeEdition: number | undefined,
  ): MatchTypePenalite {
    return new MatchTypePenalite(
      row.code,
      row.libelle,
      dureeEdition ?? row.dureeMinutesDefaut * 60,
      row.actif,
    );
  }
}
