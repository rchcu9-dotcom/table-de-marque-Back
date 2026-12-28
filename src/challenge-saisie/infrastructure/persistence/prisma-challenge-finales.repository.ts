import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import {
  SELECT_JOUEUR_FINALES,
  candidatsDepuisJoueurs,
  resultatsDepuisLignes,
  tirageDepuisLignes,
} from '@/infrastructure/persistence/mysql/challenge-finales.mapping';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  DISCIPLINE_VITESSE_GARDIENS,
  DISCIPLINE_VITESSE_JOUEURS,
  cleCourse,
  definitionFinales,
  type CandidatJ1,
  type DisciplineFinale,
  type Qualifie,
  type RefCourse,
  type ResultatCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import {
  ChallengeFinalesRepository,
  CourseDejaEnregistreeError,
  type ArriveeAEnregistrer,
} from '../../domain/repositories/challenge-finales.repository';

/** « QF3 » d'une trace RESULTAT, ou null si details_json est illisible. */
function courseDeTrace(detailsJson: string | null): string | null {
  try {
    const d = JSON.parse(detailsJson ?? 'null') as {
      tour?: TourFinale;
      numero?: number;
    } | null;
    return d?.tour && d.numero ? cleCourse(d.tour, d.numero) : null;
  } catch {
    return null;
  }
}

@Injectable()
export class PrismaChallengeFinalesRepository extends ChallengeFinalesRepository {
  /** Mémorisé une fois vrai : les tables ne sont jamais supprimées à chaud. */
  private tablesPresentes = false;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async finalesDisponibles(): Promise<boolean> {
    if (this.tablesPresentes) return true;
    const rows = await this.prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN ('challenge_finales_tirage', 'challenge_finales_arrivees')
    `;
    this.tablesPresentes = Number(rows[0]?.n ?? 0) === 2;
    return this.tablesPresentes;
  }

  async lireCandidatsJ1(
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<CandidatJ1[]> {
    return candidatsDepuisJoueurs(
      await this.prisma.taJoueur.findMany({ select: SELECT_JOUEUR_FINALES }),
      discipline,
    );
  }

  async lireEquipes(
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<{ taEquipeId: number; nom: string }[]> {
    const equipes = await this.prisma.taEquipe.findMany({
      select: { id: true, equipe: true },
      orderBy: { equipe: 'asc' },
    });
    const toutes = equipes.map((e) => ({ taEquipeId: e.id, nom: e.equipe }));
    if (discipline !== DISCIPLINE_VITESSE_GARDIENS) return toutes;
    const joueurs = await this.prisma.taJoueur.findMany({
      select: { equipeId: true, position: true },
    });
    const avecGardien = new Set(
      joueurs
        .filter((j) => estGardien({ POSITION: j.position }))
        .map((j) => j.equipeId),
    );
    return toutes.filter((e) => avecGardien.has(e.taEquipeId));
  }

  async lireTirage(
    editionId: number,
    discipline: DisciplineFinale,
  ): Promise<{ qualifies: Qualifie[]; figeLe: Date | null }> {
    const lignes = await this.prisma.challengeFinaleTirage.findMany({
      where: { editionId, discipline },
    });
    if (lignes.length === 0) return { qualifies: [], figeLe: null };
    const joueurs = await this.prisma.taJoueur.findMany({
      where: { id: { in: lignes.map((l) => l.taJoueurId) } },
      select: SELECT_JOUEUR_FINALES,
    });
    return {
      qualifies: tirageDepuisLignes(lignes, joueurs),
      figeLe: lignes[0].figeLe,
    };
  }

  async lireResultats(
    editionId: number,
    discipline: DisciplineFinale,
  ): Promise<ResultatCourse[]> {
    return resultatsDepuisLignes(
      await this.prisma.challengeFinaleArrivee.findMany({
        where: { editionId, discipline },
      }),
    );
  }

  async validerCourse(cmd: {
    editionId: number;
    discipline: DisciplineFinale;
    tour: TourFinale;
    numero: number;
    arrivees: ArriveeAEnregistrer[];
    tirageAFiger: Qualifie[] | null;
    saisiPar: number;
  }): Promise<void> {
    const { editionId, discipline, tour, numero, saisiPar } = cmd;
    const { atelierTrace } = definitionFinales(discipline);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (cmd.tirageAFiger) {
          // skipDuplicates : deux tablettes peuvent valider deux premières
          // courses différentes en même temps, avec le même tirage.
          await tx.challengeFinaleTirage.createMany({
            data: cmd.tirageAFiger.map((q) => ({
              editionId,
              discipline,
              taJoueurId: q.taJoueurId,
              taEquipeId: q.taEquipeId,
              rangJ1: q.rangJ1,
              tempsJ1Ms: q.tempsJ1Ms,
              courseInitiale: q.quart,
              figePar: saisiPar,
            })),
            skipDuplicates: true,
          });
        }
        await tx.challengeFinaleArrivee.createMany({
          data: cmd.arrivees.map((a) => ({
            editionId,
            discipline,
            tour,
            numero,
            taJoueurId: a.taJoueurId,
            couloir: a.couloir,
            place: a.place,
            abandon: a.abandon,
            valideePar: saisiPar,
          })),
        });
        await tx.challengeSaisie.createMany({
          data: cmd.arrivees.map((a) => ({
            editionId,
            taJoueurId: a.taJoueurId,
            taEquipeId: a.taEquipeId,
            atelier: atelierTrace,
            nature: 'RESULTAT',
            detailsJson: JSON.stringify({
              tour,
              numero,
              couloir: a.couloir,
              place: a.place,
              abandon: a.abandon,
            }),
            saisiPar,
          })),
        });
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new CourseDejaEnregistreeError();
      }
      throw err;
    }
  }

  async rouvrirCourses(cmd: {
    editionId: number;
    discipline: DisciplineFinale;
    courses: RefCourse[];
    cause: RefCourse;
    saisiPar: number;
  }): Promise<void> {
    const { editionId, discipline, saisiPar } = cmd;
    const { atelierTrace } = definitionFinales(discipline);
    const courses = cmd.courses.map(({ tour, numero }) => ({ tour, numero }));
    const cles = new Set(courses.map((c) => cleCourse(c.tour, c.numero)));
    await this.prisma.$transaction(async (tx) => {
      const effacees = await tx.challengeFinaleArrivee.findMany({
        where: { editionId, discipline, OR: courses },
        select: { taJoueurId: true },
      });
      const traces = await tx.challengeSaisie.findMany({
        where: {
          editionId,
          atelier: atelierTrace,
          taJoueurId: { in: effacees.map((a) => a.taJoueurId) },
        },
        select: {
          id: true,
          taJoueurId: true,
          taEquipeId: true,
          nature: true,
          annuleId: true,
          detailsJson: true,
        },
      });
      const annulees = new Set(traces.map((t) => t.annuleId));
      const aAnnuler = traces.filter(
        (t) =>
          t.nature === 'RESULTAT' &&
          !annulees.has(t.id) &&
          cles.has(courseDeTrace(t.detailsJson) ?? ''),
      );
      await tx.challengeSaisie.createMany({
        data: aAnnuler.map((t) => ({
          editionId,
          taJoueurId: t.taJoueurId,
          taEquipeId: t.taEquipeId,
          atelier: atelierTrace,
          nature: 'ANNULATION',
          annuleId: t.id,
          detailsJson: JSON.stringify({ cause: cmd.cause }),
          saisiPar,
        })),
      });
      await tx.challengeFinaleArrivee.deleteMany({
        where: { editionId, discipline, OR: courses },
      });
      const restantes = await tx.challengeFinaleArrivee.count({
        where: { editionId, discipline },
      });
      if (restantes === 0) {
        await tx.challengeFinaleTirage.deleteMany({
          where: { editionId, discipline },
        });
      }
    });
  }
}
