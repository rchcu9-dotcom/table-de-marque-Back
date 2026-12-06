import { Controller, Get, ParseIntPipe, Query } from '@nestjs/common';
import { Public } from '@/auth/decorators/public.decorator';
import { CacheSnapshotService } from '@/infrastructure/cache/cache.snapshot.service';
import { GetStructureTournoiUseCase } from '../../application/use-cases/tournoi-public/get-structure-tournoi.usecase';
import { GetCreneauxActivitePublicsUseCase } from '../../application/use-cases/tournoi-public/get-creneaux-activite-publics.usecase';
import { GetClassementsGroupesUseCase } from '../../application/use-cases/tournoi-public/get-classements-groupes.usecase';
import type { ClassementGroupe } from '../../domain/structure/classements-groupes';
import type {
  CreneauActivitePublic,
  StructureTournoi,
} from '../../domain/structure/structure-tournoi';

/**
 * Lectures publiques de la structure du tournoi (spec dans-le-planning-on-ne-
 * voit-pas-les-challenges-ni-les-repas-, Arch D1). Les routes figurent
 * dans PUBLIC_ROUTES (test/auth/route-access-inventory.spec.ts).
 */
@Controller('tournoi')
@Public()
export class TournoiPublicController {
  constructor(
    private readonly getStructure: GetStructureTournoiUseCase,
    private readonly getCreneaux: GetCreneauxActivitePublicsUseCase,
    private readonly getClassementsGroupes: GetClassementsGroupesUseCase,
    private readonly cache: CacheSnapshotService,
  ) {}

  @Get('structure')
  structure(): Promise<StructureTournoi> {
    return this.cache.staleWhileRevalidate('structure', () =>
      this.getStructure.execute(),
    );
  }

  /**
   * Classements des groupes de poule du graphe (spec tournoi-5v5-selon-formule-
   * sportive, A4). Données live : pas de cache SWR (seule la structure l'est).
   */
  @Get('classements-groupes')
  async classementsGroupes(): Promise<ClassementGroupe[]> {
    const structure = await this.structure();
    return this.getClassementsGroupes.execute(structure);
  }

  /** D9 : la liste complète est en cache ; `equipeId` (ta_equipes.ID) filtre après lecture. */
  @Get('creneaux-activite')
  async creneauxActivite(
    @Query('equipeId', new ParseIntPipe({ optional: true }))
    equipeId?: number,
  ): Promise<CreneauActivitePublic[]> {
    const tous = await this.cache.staleWhileRevalidate(
      'creneaux-activite',
      () => this.getCreneaux.execute(),
    );
    if (equipeId == null) return tous;
    return tous.filter((c) => c.equipeId === equipeId);
  }
}
