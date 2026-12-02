import { Inject, Injectable } from '@nestjs/common';
import {
  FORMAT_GRAPHE_REPOSITORY,
  FormatGrapheRepository,
} from '../../../domain/repositories/format-graphe.repository';
import {
  EquipeAEquilibrer,
  PouleCapacite,
  proposerRepartition,
} from '../../../domain/services/equilibrage-poules';
import { groupesPhase1 } from '../../../domain/regles/equipes-retenues';
import { ProposerAffectationsDto } from '../../dto/affectation/proposer-affectations.dto';
import { PropositionAffectationDto } from '../../dto/affectation/equipe-candidate.dto';
import { GetEquipesCandidatesUseCase } from './get-equipes-candidates.usecase';

const cleRef = (id: number) => `ref:${id}`;
const cleLibre = (placeId: number) => `libre:${placeId}`;

/**
 * « Proposer une répartition équilibrée » (spec §2.3) : suggestion calculée
 * par l'algorithme pur du domaine, JAMAIS persistée. Lecture seule, donc pas
 * de contrôle de verrou (la proposition reste consultable).
 */
@Injectable()
export class ProposerAffectationsUseCase {
  constructor(
    @Inject(FORMAT_GRAPHE_REPOSITORY)
    private readonly repo: FormatGrapheRepository,
    private readonly candidates: GetEquipesCandidatesUseCase,
  ) {}

  async execute(
    editionId: number,
    dto: ProposerAffectationsDto,
  ): Promise<PropositionAffectationDto> {
    const graine = dto.graine ?? editionId;
    const conserver = dto.conserverAffectationsExistantes ?? true;
    const graphe = await this.repo.getGraphe(editionId);
    const candidates = await this.candidates.execute(editionId, graphe);
    const parRef = new Map(candidates.map((c) => [c.equipeRefId, c]));

    const rangParRef = new Map<number, number>();
    (dto.tetesDeSerie ?? []).forEach((id, i) => {
      if (!rangParRef.has(id)) rangParRef.set(id, i + 1);
    });

    const libres = new Map<string, string>(); // cle → libellé
    const poules: PouleCapacite[] = groupesPhase1(graphe).map((g) => {
      const places = [...g.places]
        .filter((p) => p.origine === 'ALIAS')
        .sort((a, b) => a.position - b.position);
      const figees = new Map<number, string>();
      if (conserver) {
        for (const p of places) {
          if (p.equipeRefId != null) figees.set(p.id, cleRef(p.equipeRefId));
          else if (p.equipeLibelle != null) {
            figees.set(p.id, cleLibre(p.id));
            libres.set(cleLibre(p.id), p.equipeLibelle);
          }
        }
      }
      return {
        groupeId: g.id,
        nom: g.nom,
        placeIds: places.map((p) => p.id),
        figees,
      };
    });

    // Équipes à répartir : les retenues (statut retenu ou déjà placées). Sans
    // conservation, les équipes libres déjà placées sont perdues (non
    // rattachées au référentiel) : elles restent hors proposition.
    const equipes: EquipeAEquilibrer[] = candidates
      .filter((c) => c.retenue)
      .map((c) => ({
        cle: cleRef(c.equipeRefId),
        nom: c.nom,
        groupeRegional: c.groupeRegional,
        rangPrecedent: rangParRef.get(c.equipeRefId) ?? null,
      }));
    for (const [cle, nom] of libres) {
      equipes.push({ cle, nom, groupeRegional: null, rangPrecedent: null });
    }

    const resultat = proposerRepartition(equipes, poules, graine);
    const groupeParPlace = new Map<number, number>();
    for (const p of poules)
      for (const id of p.placeIds) groupeParPlace.set(id, p.groupeId);
    const refDeCle = (cle: string) =>
      cle.startsWith('ref:') ? Number(cle.slice(4)) : null;

    return {
      graine,
      affectations: resultat.affectations.map(({ placeId, cle }) => {
        const ref = refDeCle(cle);
        const libelle = ref == null ? (libres.get(cle) ?? null) : null;
        return {
          placeId,
          groupeId: groupeParPlace.get(placeId) as number,
          equipeRefId: ref,
          equipeLibelle: libelle,
          nom: ref != null ? (parRef.get(ref)?.nom ?? cle) : (libelle ?? cle),
        };
      }),
      repartitionRegionale: resultat.repartitionRegionale,
      tetesDeSerie: resultat.tetesDeSerie
        .filter((t) => refDeCle(t.cle) != null)
        .map((t) => ({
          equipeRefId: refDeCle(t.cle) as number,
          groupeId: t.groupeId,
        })),
      nonPlacees: resultat.nonPlacees
        .filter((c) => refDeCle(c) != null)
        .map((c) => {
          const id = refDeCle(c) as number;
          return { equipeRefId: id, nom: parRef.get(id)?.nom ?? c };
        }),
      avertissements: resultat.avertissements,
    };
  }
}
