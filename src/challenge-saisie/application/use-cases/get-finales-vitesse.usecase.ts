import { Inject, Injectable } from '@nestjs/common';
import {
  DISCIPLINE_VITESSE_JOUEURS,
  FinalesImpossiblesError,
  composerQuarts,
  construireTableau,
  definitionFinales,
  dependantesValidees,
  qualifierJ1,
  type DisciplineFinale,
  type Qualifie,
  type TableauFinales,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  CHALLENGE_FINALES_REPOSITORY,
  ChallengeFinalesRepository,
} from '../../domain/repositories/challenge-finales.repository';
import {
  ChallengeSaisieContexteService,
  type ContexteSaisie,
} from '../services/challenge-saisie-contexte.service';
import { erreurs } from '../challenge-saisie.errors';
import type { CoureurDto, FinalesVitesseDto } from '../dto/finales-vitesse.dto';

export type EtatFinales = {
  fige: boolean;
  figeLe: Date | null;
  tirage: Qualifie[];
  tableau: TableauFinales;
};

/**
 * État des finales vitesse d'une discipline (joueurs par défaut, ou gardiens) : tirage figé, ou calculé en direct depuis le J1
 * tant qu'aucune course n'est validée, puis tableau déduit des arrivées.
 */
@Injectable()
export class GetFinalesVitesseUseCase {
  constructor(
    @Inject(CHALLENGE_FINALES_REPOSITORY)
    private readonly repo: ChallengeFinalesRepository,
    private readonly contexte: ChallengeSaisieContexteService,
  ) {}

  async execute(
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<FinalesVitesseDto> {
    const ctx = await this.contexte.pourLecture();
    await this.verifierTables();
    return this.construire(ctx, discipline);
  }

  async verifierTables(): Promise<void> {
    if (!(await this.repo.finalesDisponibles())) {
      throw erreurs.finalesIndisponibles();
    }
  }

  async charger(
    editionId: number,
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<EtatFinales> {
    const [fige, resultats] = await Promise.all([
      this.repo.lireTirage(editionId, discipline),
      this.repo.lireResultats(editionId, discipline),
    ]);
    const estFige = fige.qualifies.length > 0;
    const tirage = estFige ? fige.qualifies : await this.tirageDuJ1(discipline);
    return {
      fige: estFige,
      figeLe: fige.figeLe,
      tirage,
      tableau: construireTableau(
        tirage,
        resultats,
        definitionFinales(discipline),
      ),
    };
  }

  /** Construction sans revérifier le contexte (après une écriture). */
  async construire(
    ctx: ContexteSaisie,
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<FinalesVitesseDto> {
    const def = definitionFinales(discipline);
    const [etat, equipes] = await Promise.all([
      this.charger(ctx.editionId, discipline),
      this.repo.lireEquipes(discipline),
    ]);
    const { tirage, tableau } = etat;
    const nomEquipe = new Map(equipes.map((e) => [e.taEquipeId, e.nom]));
    const coureurs = new Map<number, CoureurDto>(
      tirage.map((q) => [
        q.taJoueurId,
        {
          taJoueurId: q.taJoueurId,
          numero: q.numero,
          prenom: q.prenom,
          nom: q.nom,
          taEquipeId: q.taEquipeId,
          equipeNom: nomEquipe.get(q.taEquipeId) ?? `Équipe ${q.taEquipeId}`,
          rangJ1: q.rangJ1,
          tempsJ1Ms: q.tempsJ1Ms,
        },
      ]),
    );
    // Les partants viennent toujours du tirage (construireTableau).
    const coureur = (id: number): CoureurDto => coureurs.get(id)!;
    const tour = (t: TourFinale) => ({
      validees: tableau.tours[t].validees,
      total: tableau.tours[t].total,
      courses: tableau.tours[t].courses.map((c) => ({
        ...c,
        partants: c.partants.map(coureur),
        valideeLe: c.valideeLe?.toISOString() ?? null,
        dependantesValidees:
          c.statut === 'VALIDEE'
            ? dependantesValidees(tableau, c.tour, c.numero, def)
            : [],
      })),
    });
    const qualifiesParEquipe = new Map<number, number>();
    for (const q of tirage) {
      qualifiesParEquipe.set(
        q.taEquipeId,
        (qualifiesParEquipe.get(q.taEquipeId) ?? 0) + 1,
      );
    }
    return {
      discipline,
      saisieOuverte: ctx.saisieOuverte,
      fige: etat.fige,
      figeLe: etat.figeLe?.toISOString() ?? null,
      qualifies: tableau.qualifies.map((q) => ({
        ...coureur(q.taJoueurId),
        quart: q.quart,
      })),
      tours: { QF: tour('QF'), DF: tour('DF'), F: tour('F') },
      prochaineCourse: tableau.prochaineCourse,
      classementFinal:
        tableau.classementFinal?.map((a) => ({
          ...coureur(a.taJoueurId),
          place: a.place,
          abandon: a.abandon,
        })) ?? null,
      anomalies: {
        equipesIncompletes: equipes
          .map((e) => ({
            ...e,
            tempsSaisis: qualifiesParEquipe.get(e.taEquipeId) ?? 0,
          }))
          .filter((e) => e.tempsSaisis < def.qualifiesParEquipe),
      },
    };
  }

  private async tirageDuJ1(discipline: DisciplineFinale): Promise<Qualifie[]> {
    const def = definitionFinales(discipline);
    const candidats = await this.repo.lireCandidatsJ1(discipline);
    try {
      return composerQuarts(qualifierJ1(candidats, def), def);
    } catch (err) {
      if (err instanceof FinalesImpossiblesError) {
        throw erreurs.finalesImpossibles(err.nbQualifies, err.minimum);
      }
      throw err;
    }
  }
}
