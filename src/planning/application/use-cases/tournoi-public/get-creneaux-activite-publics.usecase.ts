import { Inject, Injectable } from '@nestjs/common';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import {
  TOURNOI_PUBLIC_READER,
  TournoiPublicReader,
} from '../../../domain/repositories/tournoi-public.reader';
import {
  CreneauActivitePublic,
  joursStructure,
  planningPublie,
} from '../../../domain/structure/structure-tournoi';
import { construireCreneauxPublics } from '../../../domain/structure/creneaux-publics';

/**
 * GET /tournoi/creneaux-activite (spec §2.2) : tous les créneaux affectés de
 * l'édition publique, `[]` tant que le planning n'est pas publié (Arch D3).
 * Le filtre par équipe est appliqué par le contrôleur, après le cache (D9).
 */
@Injectable()
export class GetCreneauxActivitePublicsUseCase {
  constructor(
    private readonly editions: EditionResolverService,
    @Inject(TOURNOI_PUBLIC_READER)
    private readonly reader: TournoiPublicReader,
  ) {}

  async execute(): Promise<CreneauActivitePublic[]> {
    const edition = await this.editions.getEditionActive();
    if (!planningPublie(edition.etape, edition.affichagePlanningPublic)) {
      return [];
    }
    const { jours, ...donnees } = await this.reader.lireCreneaux(edition.id);
    return construireCreneauxPublics({
      publie: true,
      jours: joursStructure(jours, donnees.legacy),
      ...donnees,
    });
  }
}
