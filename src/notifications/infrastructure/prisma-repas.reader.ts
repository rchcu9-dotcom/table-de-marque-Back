import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { construireCreneauxPublics } from '@/planning/domain/structure/creneaux-publics';
import { estActiviteRepas } from '@/planning/domain/structure/structure-commun';
import { joursStructure } from '@/planning/domain/structure/structure-tournoi';
import { PrismaTournoiPublicReader } from '@/planning/infrastructure/persistence/prisma-tournoi-public.reader';
import { debutsAAnnoncer, repasAAnnoncer } from '../domain/fenetre-repas';

export type Repas = {
  creneauId: number;
  taEquipeId: number;
  equipeNom: string;
  debut: Date;
};

/** Repas du planning public, lus sans cache. À n'appeler que si le planning est publié. */
@Injectable()
export class PrismaRepasReader {
  private readonly lectures = new Map<number, Promise<Repas[]>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly planning: PrismaTournoiPublicReader,
  ) {}

  async repasDus(editionId: number, maintenant: Date): Promise<Repas[]> {
    // Une seule requête quand aucun repas n'approche : c'est le cas presque toute la journée.
    const { apres, jusqua } = debutsAAnnoncer(maintenant);
    const proches = await this.prisma.creneauActivite.findMany({
      where: { editionId, heureDebut: { gt: apres, lte: jusqua } },
      select: { activite: { select: { label: true } } },
    });
    if (!proches.some((c) => estActiviteRepas(c.activite.label))) return [];
    const repas = await this.lireTous(editionId);
    return repas.filter((r) => repasAAnnoncer(r.debut, maintenant));
  }

  /** null si le créneau n'existe plus, n'est plus un repas ou n'a pas d'équipe connue. */
  async lireRepas(editionId: number, creneauId: number): Promise<Repas | null> {
    const repas = await this.lireTous(editionId);
    return repas.find((r) => r.creneauId === creneauId) ?? null;
  }

  /** Les lectures simultanées partagent la même promesse. Rien n'est gardé ensuite. */
  private lireTous(editionId: number): Promise<Repas[]> {
    const enCours = this.lectures.get(editionId);
    if (enCours) return enCours;
    const lecture = this.lire(editionId).finally(() =>
      this.lectures.delete(editionId),
    );
    this.lectures.set(editionId, lecture);
    return lecture;
  }

  private async lire(editionId: number): Promise<Repas[]> {
    const { jours, ...donnees } = await this.planning.lireCreneaux(editionId);
    // Horaires de 2026, recopiés pour l'affichage : jamais annoncés.
    if (donnees.legacy) return [];
    const creneaux = construireCreneauxPublics({
      publie: true,
      jours: joursStructure(jours, null),
      ...donnees,
    });
    return creneaux.flatMap((c) =>
      c.equipeId !== null && estActiviteRepas(c.activiteLabel)
        ? [
            {
              creneauId: c.id,
              taEquipeId: c.equipeId,
              equipeNom: c.equipeNom,
              debut: new Date(c.debut),
            },
          ]
        : [],
    );
  }
}
