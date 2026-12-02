import { Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import { FormatGraphe } from '../../../domain/entities/format/format-graphe.entity';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import {
  estRetenuePourSimulation,
  placesAffectablesPhase1,
} from '../../../domain/regles/equipes-retenues';
import { EquipeCandidateDto } from '../../dto/affectation/equipe-candidate.dto';

/**
 * Équipes proposables au tirage : tout le référentiel actif, plus les
 * équipes inscrites à l'édition (même inactives) et celles déjà placées.
 * Triées : retenues d'abord, puis par nom.
 */
@Injectable()
export class GetEquipesCandidatesUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly prisma: PlanningPrismaService,
  ) {}

  async execute(
    editionId: number,
    graphe?: FormatGraphe,
  ): Promise<EquipeCandidateDto[]> {
    const g = graphe ?? (await this.repo.getGraphe(editionId));
    const placeParRef = new Map<number, number>();
    for (const p of placesAffectablesPhase1(g)) {
      if (p.equipeRefId != null) placeParRef.set(p.equipeRefId, p.id);
    }

    const inscriptions = await this.prisma.inscInscription.findMany({
      where: { editionId, equipeRefId: { not: null } },
      select: { equipeRefId: true, statut: true },
    });
    const statutParRef = new Map<number, string>();
    for (const i of inscriptions) {
      if (i.equipeRefId != null) statutParRef.set(i.equipeRefId, i.statut);
    }

    const ids = [...new Set([...statutParRef.keys(), ...placeParRef.keys()])];
    const referentiel = await this.prisma.inscEquipeReferentiel.findMany({
      where: { OR: [{ active: true }, { id: { in: ids } }] },
      select: {
        id: true,
        nom: true,
        nomComplet: true,
        logoUrl: true,
        groupeRegional: true,
        taEquipes: { select: { id: true }, take: 1, orderBy: { id: 'desc' } },
      },
    });

    return referentiel
      .map((r) => {
        const statut = statutParRef.get(r.id) ?? null;
        const placeId = placeParRef.get(r.id) ?? null;
        return {
          equipeRefId: r.id,
          nom: r.nom,
          nomComplet: r.nomComplet,
          logoUrl: r.logoUrl,
          groupeRegional: r.groupeRegional,
          statutInscription: statut,
          retenue:
            placeId != null ||
            (statut != null && estRetenuePourSimulation(statut)),
          taEquipeId: r.taEquipes[0]?.id ?? null,
          placeId,
        };
      })
      .sort(
        (a, b) =>
          Number(b.retenue) - Number(a.retenue) || a.nom.localeCompare(b.nom),
      );
  }
}
