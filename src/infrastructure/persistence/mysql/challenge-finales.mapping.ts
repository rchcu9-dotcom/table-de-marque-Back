import type {
  CandidatJ1,
  DisciplineFinale,
  Qualifie,
  ResultatCourse,
} from '@/domain/challenge/services/finales-vitesse';
import {
  DISCIPLINE_VITESSE_GARDIENS,
  DISCIPLINE_VITESSE_JOUEURS,
  cleCourse,
  estTourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';

/** Mapping commun à la saisie et à la lecture publique des finales vitesse. */

export const SELECT_JOUEUR_FINALES = {
  id: true,
  equipeId: true,
  numero: true,
  position: true,
  nom: true,
  prenom: true,
  timeVitesse: true,
  gardienTimeVitesse: true,
} as const;

export type JoueurFinales = {
  id: number;
  equipeId: number;
  numero: number;
  position: string;
  nom: string;
  prenom: string;
  timeVitesse: number;
  gardienTimeVitesse: number;
};

/**
 * Joueurs de champ ou gardiens, selon la discipline, dont la vitesse J1 est
 * saisie (même règle que `atelierSaisi`).
 */
export function candidatsDepuisJoueurs(
  joueurs: JoueurFinales[],
  discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
): CandidatJ1[] {
  const gardiens = discipline === DISCIPLINE_VITESSE_GARDIENS;
  const tempsJ1 = (j: JoueurFinales) =>
    gardiens ? j.gardienTimeVitesse : j.timeVitesse;
  return joueurs
    .filter(
      (j) =>
        estGardien({ POSITION: j.position }) === gardiens && tempsJ1(j) > 0,
    )
    .map((j) => ({
      taJoueurId: j.id,
      taEquipeId: j.equipeId,
      numero: j.numero,
      prenom: j.prenom,
      nom: j.nom,
      tempsJ1Ms: tempsJ1(j),
    }));
}

/** Tirage figé, complété des noms de ta_joueurs (joueur disparu : libellé neutre). */
export function tirageDepuisLignes(
  lignes: {
    taJoueurId: number;
    taEquipeId: number;
    rangJ1: number;
    tempsJ1Ms: number;
    courseInitiale: number;
  }[],
  joueurs: JoueurFinales[],
): Qualifie[] {
  const parId = new Map(joueurs.map((j) => [j.id, j]));
  return lignes
    .map((l) => {
      const j = parId.get(l.taJoueurId);
      return {
        taJoueurId: l.taJoueurId,
        taEquipeId: l.taEquipeId,
        numero: j?.numero ?? 0,
        prenom: j?.prenom ?? '',
        nom: j?.nom ?? `Joueur ${l.taJoueurId}`,
        tempsJ1Ms: l.tempsJ1Ms,
        rangJ1: l.rangJ1,
        quart: l.courseInitiale,
      };
    })
    .sort((a, b) => a.rangJ1 - b.rangJ1);
}

export function resultatsDepuisLignes(
  lignes: {
    tour: string;
    numero: number;
    taJoueurId: number;
    place: number | null;
    abandon: boolean;
    valideeLe: Date;
  }[],
): ResultatCourse[] {
  const parCourse = new Map<string, ResultatCourse>();
  for (const l of lignes) {
    if (!estTourFinale(l.tour)) continue;
    const cle = cleCourse(l.tour, l.numero);
    const course = parCourse.get(cle) ?? {
      tour: l.tour,
      numero: l.numero,
      arrivees: [],
      valideeLe: l.valideeLe,
    };
    course.arrivees.push({
      taJoueurId: l.taJoueurId,
      place: l.place,
      abandon: l.abandon,
    });
    parCourse.set(cle, course);
  }
  return [...parCourse.values()];
}
