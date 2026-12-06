import { Inject, Injectable } from '@nestjs/common';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import {
  TOURNOI_PUBLIC_READER,
  TournoiPublicReader,
} from '../../../domain/repositories/tournoi-public.reader';
import {
  construireStructure,
  StructureTournoi,
} from '../../../domain/structure/structure-tournoi';

/**
 * GET /tournoi/structure (spec §2.1) : structure publique de l'édition
 * affichée publiquement (même résolution que GET /inscription/edition/courante).
 */
@Injectable()
export class GetStructureTournoiUseCase {
  constructor(
    private readonly editions: EditionResolverService,
    @Inject(TOURNOI_PUBLIC_READER)
    private readonly reader: TournoiPublicReader,
  ) {}

  async execute(): Promise<StructureTournoi> {
    const edition = await this.editions.getEditionActive();
    const donnees = await this.reader.lireStructure(edition.id);
    return construireStructure({
      edition: {
        id: edition.id,
        etape: edition.etape,
        affichagePlanningPublic: edition.affichagePlanningPublic === true,
        dureeMatchPouleMin: edition.dureeMatchPouleMin,
        dureeMatchFinalMin: edition.dureeMatchFinalMin,
      },
      ...donnees,
    });
  }
}
