import { Inject, Injectable } from '@nestjs/common';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { ClassementPouleEngine } from '@/domain/equipe/services/classement-poule.engine';
import {
  TOURNOI_PUBLIC_READER,
  TournoiPublicReader,
} from '../../../domain/repositories/tournoi-public.reader';
import type { StructureTournoi } from '../../../domain/structure/structure-tournoi';
import {
  ClassementGroupe,
  construireClassementsGroupes,
} from '../../../domain/structure/classements-groupes';

/**
 * GET /tournoi/classements-groupes (spec tournoi-5v5-selon-formule-sportive,
 * Arch A4) : classements des groupes de poule du graphe de l'édition publique,
 * calculés depuis le rattachement match ↔ groupe (ADR-008) avec le même moteur
 * et la même règle de score que les classements existants (A5).
 *
 * La structure (natures des groupes, publication) est fournie par l'appelant,
 * qui la lit dans le cache SWR.
 */
@Injectable()
export class GetClassementsGroupesUseCase {
  private readonly engine = new ClassementPouleEngine();

  constructor(
    private readonly editions: EditionResolverService,
    @Inject(TOURNOI_PUBLIC_READER)
    private readonly reader: TournoiPublicReader,
  ) {}

  async execute(structure: StructureTournoi): Promise<ClassementGroupe[]> {
    // D3 : rien avant publication.
    if (!structure.planningPublie) return [];
    const groupes = structure.phases.flatMap((p) =>
      p.groupes
        .filter((g) => g.id > 0)
        .map((g) => ({ id: g.id, nature: g.nature })),
    );
    if (groupes.length === 0) return [];

    const edition = await this.editions.getEditionActive();
    if (edition.id !== structure.editionId) return [];
    const donnees = await this.reader.lireClassementsGroupes(edition.id);
    if (donnees.matchs.length === 0) return [];

    const regles = edition.reglesTieBreak;
    return construireClassementsGroupes(
      {
        groupes,
        ...donnees,
        reglesTieBreak: Array.isArray(regles) ? (regles as string[]) : null,
      },
      this.engine,
    );
  }
}
