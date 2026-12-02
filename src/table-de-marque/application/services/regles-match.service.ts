import { Inject, Injectable } from '@nestjs/common';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import {
  AGENDA_GLACE_REPOSITORY,
  AgendaGlaceRepository,
} from '../../domain/repositories/agenda-glace.repository';
import {
  MATCH_TYPE_PENALITE_REPOSITORY,
  MatchTypePenaliteRepository,
} from '../../domain/repositories/match-type-penalite.repository';

export const DUREE_PENALITE_MIN_SECONDES = 30;
export const DUREE_PENALITE_MAX_SECONDES = 1200;
export const DUREE_PENALITE_PAS_SECONDES = 30;

/** Durée de pénalité valide : 0,5 à 20 min par pas de 0,5 min (spec §2.3). */
export function dureePenaliteValide(secondes: number): boolean {
  return (
    Number.isInteger(secondes) &&
    secondes >= DUREE_PENALITE_MIN_SECONDES &&
    secondes <= DUREE_PENALITE_MAX_SECONDES &&
    secondes % DUREE_PENALITE_PAS_SECONDES === 0
  );
}

/** Repli si aucune édition active n'est trouvée (durée de match de poule par défaut). */
const DUREE_MATCH_POULE_DEFAUT_MIN = 27;

export type TypePenaliteRegle = {
  code: string;
  libelle: string;
  dureeSecondesDefaut: number;
};

export type ReglesMatch = {
  numMatch: number;
  /** Finales : duree_match_final_min ; sinon (poules, 3v3, match hors agenda) duree_match_poule_min. */
  tempsReglementaireSecondes: number;
  typesPenalite: TypePenaliteRegle[];
  dureePenaliteMin: number;
  dureePenaliteMax: number;
  dureePenalitePas: number;
};

/** Règles de saisie d'un match, pour l'édition active (spec §2.3 et §2.5). */
@Injectable()
export class ReglesMatchService {
  constructor(
    private readonly editionResolver: EditionResolverService,
    @Inject(AGENDA_GLACE_REPOSITORY)
    private readonly agendaRepo: AgendaGlaceRepository,
    @Inject(MATCH_TYPE_PENALITE_REPOSITORY)
    private readonly typeRepo: MatchTypePenaliteRepository,
  ) {}

  async getRegles(numMatch: number): Promise<ReglesMatch> {
    const [edition, lignes] = await Promise.all([
      this.editionResolver.getEditionActive().catch(() => null),
      this.agendaRepo.findLignes(),
    ]);
    const ligne = lignes.find(
      (l) => l.type === 'match' && l.numMatch === numMatch,
    );
    const finale = ligne?.type === 'match' && ligne.phase === 'finales';

    const minutes = finale
      ? (edition?.dureeMatchFinalMin ?? DUREE_MATCH_POULE_DEFAUT_MIN)
      : (edition?.dureeMatchPouleMin ?? DUREE_MATCH_POULE_DEFAUT_MIN);

    const types = await this.typeRepo.findAllPourEdition(edition?.id ?? null);

    return {
      numMatch,
      tempsReglementaireSecondes: minutes * 60,
      typesPenalite: types.map((t) => ({
        code: t.code,
        libelle: t.libelle,
        dureeSecondesDefaut: t.dureeSecondesDefaut,
      })),
      dureePenaliteMin: DUREE_PENALITE_MIN_SECONDES,
      dureePenaliteMax: DUREE_PENALITE_MAX_SECONDES,
      dureePenalitePas: DUREE_PENALITE_PAS_SECONDES,
    };
  }
}
