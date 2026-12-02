import { Inject, Injectable } from '@nestjs/common';
import { Equipe } from '@/domain/equipe/entities/equipe.entity';
import {
  EQUIPE_REPOSITORY,
  EquipeRepository,
} from '@/domain/equipe/repositories/equipe.repository';
import { normalizeKey } from '@/infrastructure/persistence/mysql/mysql-utils';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import {
  PLANNING_MATCH_SLOT_REPOSITORY,
  PlanningMatchSlotRepository,
} from '@/planning/domain/repositories/planning-match-slot.repository';
import { ResolutionResult } from '@/planning/application/services/planning-placeholder-resolver.service';
import {
  ImpactResultat,
  LigneClassementImpact,
  PlaceImpact,
  variation,
} from '../../domain/resultat-match';

export type PhotoResultat = {
  pouleCode: string | null;
  classement: Equipe[] | null;
  slots: PlanningMatchSlot[];
};

export function versPlaceImpact(
  slot: PlanningMatchSlot,
  raison?: string,
): PlaceImpact {
  return {
    slotId: slot.id,
    numMatch: slot.numMatch,
    cote: slot.cote,
    libellePlaceholder: slot.libellePlaceholder,
    equipeNom: slot.resolu ? slot.equipeNomResolu : null,
    ...(raison ? { raison } : {}),
  };
}

/**
 * Impact d'une validation (spec §2.3, onglet « Impact ») : classement de la poule avant
 * et après (le classement ne compte que les matchs VALIDE), places nouvellement
 * attribuées et places dépendantes restées en attente.
 */
@Injectable()
export class ImpactResultatService {
  constructor(
    @Inject(EQUIPE_REPOSITORY)
    private readonly equipeRepo: EquipeRepository,
    @Inject(PLANNING_MATCH_SLOT_REPOSITORY)
    private readonly slotRepo: PlanningMatchSlotRepository,
  ) {}

  async photographier(
    pouleCode: string | null,
    slots: PlanningMatchSlot[],
  ): Promise<PhotoResultat> {
    const classement = pouleCode ? await this.lireClassement(pouleCode) : null;
    return { pouleCode, classement, slots };
  }

  async comparer(
    numMatch: number,
    avant: PhotoResultat,
    resolutions: ResolutionResult[],
    erreurResolution: string | null,
  ): Promise<ImpactResultat> {
    const apres = avant.pouleCode
      ? await this.lireClassement(avant.pouleCode)
      : null;

    const rangAvant = new Map(
      (avant.classement ?? []).map((e) => [normalizeKey(e.name), e.rang]),
    );
    const classement: LigneClassementImpact[] = (apres ?? []).map((e) => {
      const ra = rangAvant.get(normalizeKey(e.name)) ?? null;
      return {
        equipeNom: e.name,
        rangAvant: ra,
        rangApres: e.rang,
        joues: e.joues,
        points: e.points,
        diff: e.diff,
        variation: variation(ra, e.rang),
      };
    });

    // Places : état relu après résolution, comparé à la photo d'avant.
    const ambiguites = new Map<number, string>();
    for (const r of resolutions)
      if (r.ambigu) ambiguites.set(r.slot.id, r.raison);
    const placesAttribuees: PlaceImpact[] = [];
    const placesEnAttente: PlaceImpact[] = [];
    for (const s of avant.slots) {
      const relu = (await this.slotRepo.findById(s.id)) ?? s;
      if (relu.resolu && !s.resolu)
        placesAttribuees.push(versPlaceImpact(relu));
      else if (!relu.resolu)
        placesEnAttente.push(versPlaceImpact(relu, ambiguites.get(s.id)));
    }

    return {
      numMatch,
      pouleCode: avant.pouleCode,
      classement,
      placesAttribuees,
      placesEnAttente,
      erreurResolution,
    };
  }

  private async lireClassement(pouleCode: string): Promise<Equipe[] | null> {
    const poule = await this.equipeRepo.findClassementByPoule(pouleCode);
    return poule ? [...poule.equipes].sort((a, b) => a.rang - b.rang) : null;
  }
}
