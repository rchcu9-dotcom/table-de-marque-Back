import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';

export type LigneNomEquipe = { nom: string; id: number };

@Injectable()
export class PrismaEquipesReader {
  constructor(private readonly prisma: PrismaService) {}

  /** Noms publics : ce sont les identifiants de GET /equipes (poules A à D du J1). */
  async nomsPublics(): Promise<LigneNomEquipe[]> {
    const lignes = await this.prisma.taClassement.findMany({
      where: { groupeNom: { in: ['A', 'B', 'C', 'D'] } },
      select: { equipe: true, equipeId: true },
      orderBy: [{ groupeNom: 'asc' }, { ordre: 'asc' }],
    });
    return lignes.map((l) => ({ nom: l.equipe, id: l.equipeId }));
  }

  async equipes(): Promise<LigneNomEquipe[]> {
    const lignes = await this.prisma.taEquipe.findMany({
      select: { id: true, equipe: true },
    });
    return lignes.map((l) => ({ nom: l.equipe, id: l.id }));
  }
}
