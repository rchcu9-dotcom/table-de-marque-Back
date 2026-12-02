import { Inject, Injectable } from '@nestjs/common';
import {
  AGENDA_GLACE_REPOSITORY,
  AgendaGlaceRepository,
  AgendaLigneMatch,
} from '@/table-de-marque/domain/repositories/agenda-glace.repository';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '@/table-de-marque/domain/repositories/match-live.repository';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import {
  PLANNING_MATCH_SLOT_REPOSITORY,
  PlanningMatchSlotRepository,
} from '@/planning/domain/repositories/planning-match-slot.repository';
import {
  ETATS_BLOQUANT_REOUVERTURE,
  MatchBloquant,
} from '../../domain/resultat-match';

/**
 * Ce qui dépend d'un résultat (spec tdm-validation-resultat-et-impact §2.1, §2.4) :
 * places de l'agenda alimentées par ce match, et matchs qui bloquent une réouverture.
 */
@Injectable()
export class DependancesResultatService {
  constructor(
    @Inject(AGENDA_GLACE_REPOSITORY)
    private readonly agendaRepo: AgendaGlaceRepository,
    @Inject(PLANNING_MATCH_SLOT_REPOSITORY)
    private readonly slotRepo: PlanningMatchSlotRepository,
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
  ) {}

  /** Ligne d'agenda du match (phase, poule), ou null s'il est hors agenda. */
  async ligneAgenda(numMatch: number): Promise<AgendaLigneMatch | null> {
    const lignes = await this.agendaRepo.findLignes();
    const ligne = lignes.find(
      (l) => l.type === 'match' && l.numMatch === numMatch,
    );
    return ligne?.type === 'match' ? ligne : null;
  }

  /**
   * Match à élimination (tirs au but exigés en cas d'égalité, cf. decisions.json) :
   * au moins une place attend son vainqueur ou son perdant, ou c'est une ligne de
   * phase « finales » hors poule (la finale elle-même). Un carré J3 (avec poule)
   * admet l'égalité.
   */
  async estAElimination(
    numMatch: number,
    ligne?: AgendaLigneMatch | null,
  ): Promise<boolean> {
    const sources = await this.slotRepo.findTousParNumMatchSource(numMatch);
    if (sources.length > 0) return true;
    const l = ligne === undefined ? await this.ligneAgenda(numMatch) : ligne;
    return !!l && l.phase === 'finales' && l.pouleCode === null;
  }

  /**
   * Places qui dépendent de ce résultat : celles dont il est la source (vainqueur /
   * perdant), et, pour un match de poule (J1/J2), toutes les places de rang de sa poule.
   */
  async placesDependantes(
    numMatch: number,
    editionId: number,
    ligne?: AgendaLigneMatch | null,
  ): Promise<PlanningMatchSlot[]> {
    const l = ligne === undefined ? await this.ligneAgenda(numMatch) : ligne;
    const [sources, poule] = await Promise.all([
      this.slotRepo.findTousParNumMatchSource(numMatch),
      l?.pouleCode && (l.jour === 'J1' || l.jour === 'J2')
        ? this.slotRepo.findByPoule(editionId, l.pouleCode)
        : Promise.resolve([] as PlanningMatchSlot[]),
    ]);
    const parId = new Map<number, PlanningMatchSlot>();
    for (const s of [...sources, ...poule]) parId.set(s.id, s);
    return [...parId.values()].sort(
      (a, b) => a.numMatch - b.numMatch || a.cote - b.cote,
    );
  }

  /** Matchs portant une place dépendante déjà commencés (EN_COURS ou au-delà). */
  async matchsBloquants(slots: PlanningMatchSlot[]): Promise<MatchBloquant[]> {
    const nums = [...new Set(slots.map((s) => s.numMatch))].sort(
      (a, b) => a - b,
    );
    const bloquants: MatchBloquant[] = [];
    for (const n of nums) {
      const live = await this.matchLiveRepo.findByNumMatch(n);
      if (live && ETATS_BLOQUANT_REOUVERTURE.has(live.etat)) {
        bloquants.push({ numMatch: n, etat: live.etat });
      }
    }
    return bloquants;
  }
}
