import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { FormatGraphe } from '../../../domain/entities/format/format-graphe.entity';
import { FormatPresetGeneratorService } from '../../services/format-preset-generator.service';
import { GenererPresetDto } from '../../dto/format-graphe/generer-preset.dto';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

@Injectable()
export class GenererPresetUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly presetGenerator: FormatPresetGeneratorService,
    private readonly editionVerrou: EditionVerrouService,
    private readonly cache?: PlanningSimulationCacheService,
  ) {}

  async execute(
    editionId: number,
    dto: GenererPresetDto,
  ): Promise<FormatGraphe> {
    // Formule sportive figée au lancement du tournoi (404 si l'édition n'existe pas).
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    // Critère d'acceptation 5 : non-régénération destructive des modifications manuelles.
    const meta = await this.repo.getMeta(editionId);
    if (meta?.modifieManuellement && !dto.forcer) {
      throw new ConflictException(
        'Le graphe a été modifié manuellement depuis la dernière génération. ' +
          'Passez forcer=true pour écraser les modifications.',
      );
    }

    const propose = this.presetGenerator.genererGraphe(dto.preset, {
      nbPoules: dto.nbPoules,
      nbEquipesParPoule: dto.nbEquipesParPoule,
      nbEquipesQualifieesParPoule: dto.nbEquipesQualifieesParPoule,
    });

    // A4 : les affectations de la Phase 1 sont reportées par (ordre du groupe,
    // position) ; celles sans place cible sont libérées.
    const graphe = await this.repo.remplacerGrapheComplet(editionId, propose);
    this.cache?.clear(editionId);
    // genererDepuisPreset = preset choisi, modifieManuellement = false
    // (remplacerGrapheComplet le remet à false via FormatMeta)
    return graphe;
  }
}
