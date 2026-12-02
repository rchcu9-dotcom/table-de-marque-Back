import { Injectable } from '@nestjs/common';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import {
  FormatGroupe,
  mecaniqueGroupe,
} from '../../domain/entities/format/format-groupe.entity';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { nombreTours } from '../../domain/services/tours-championnat';
import { verifierToursSaisis } from '../../domain/services/repartition-tours';

export type ValidationResult =
  | { valide: true }
  | { valide: false; erreurs: string[] };

@Injectable()
export class FormatGrapheValidationService {
  /**
   * Validation permissive pendant la construction : tolère les rangs
   * NON_DEFINI, signale seulement les invariants structurels violés.
   * Un groupe à 1 place est signalé (jamais valide) ; 0 places = vide,
   * acceptable en cours de construction.
   */
  validerPartiel(graphe: FormatGraphe): ValidationResult {
    const erreurs: string[] = [];

    for (const groupe of graphe.groupes) {
      if (groupe.places.length === 1) {
        erreurs.push(
          `Groupe "${groupe.nom}" (id=${groupe.id}) a exactement 1 place — il doit en avoir 0, 2 ou ≥3`,
        );
      }
    }

    return erreurs.length === 0 ? { valide: true } : { valide: false, erreurs };
  }

  /**
   * Validation stricte avant activation (génération de matchs) : tous les
   * rangs doivent être ELIMINE ou LIE, aucun NON_DEFINI ne reste, et chaque
   * groupe doit avoir exactement 2 ou ≥3 places. Une phase de poule dont les
   * tours sont saisis par jour doit en couvrir exactement le nombre (spec
   * planning-phase-sur-plusieurs-jours, P5) ; `jours` sert à nommer les jours
   * dans le message (J1, J2…).
   */
  validerActivable(
    graphe: FormatGraphe,
    jours: InscEditionJour[] = [],
  ): ValidationResult {
    const erreurs: string[] = [];
    const groupeById = new Map<number, FormatGroupe>(
      graphe.groupes.map((g) => [g.id, g]),
    );

    for (const groupe of graphe.groupes) {
      if (groupe.places.length < 2) {
        erreurs.push(
          `Groupe "${groupe.nom}" (id=${groupe.id}) a ${groupe.places.length} place(s) — minimum 2 requis`,
        );
      }
    }

    for (const lien of graphe.liens) {
      if (lien.etat === 'NON_DEFINI') {
        const groupe = groupeById.get(lien.groupeSourceId);
        erreurs.push(
          `Rang ${lien.rangSource} du groupe "${groupe?.nom ?? lien.groupeSourceId}" est NON_DEFINI — résolvez-le en ELIMINE ou en lien vers un groupe cible`,
        );
      }
    }

    erreurs.push(...this.verifierToursParJour(graphe, jours));

    return erreurs.length === 0 ? { valide: true } : { valide: false, erreurs };
  }

  /**
   * P5 : somme des tours saisis = nombre de tours de la phase (maximum des
   * tours de ses poules, P2). Phase sans poule ou sans saisie : rien à vérifier.
   */
  private verifierToursParJour(
    graphe: FormatGraphe,
    jours: InscEditionJour[],
  ): string[] {
    const erreurs: string[] = [];
    const numeroParJour = new Map(jours.map((j) => [j.id, j.numeroJour]));
    for (const phase of graphe.phases) {
      const poules = graphe.groupes.filter(
        (g) => g.phaseId === phase.id && estPoule(g),
      );
      if (poules.length === 0) continue;
      const totalTours = Math.max(
        ...poules.map((g) => nombreTours(g.places.length)),
      );
      const joursDePhase = phase.jours.map((j) => ({
        jourId: j.editionJourId,
        numeroJour: numeroParJour.get(j.editionJourId) ?? j.editionJourId,
        nbTours: j.nbTours,
        capaciteMin: 0,
      }));
      const controle = verifierToursSaisis(totalTours, joursDePhase);
      if (controle.ok) continue;
      const detailJours = [...joursDePhase]
        .sort((a, b) => a.numeroJour - b.numeroJour)
        .map((j) => {
          const nom = numeroParJour.has(j.jourId)
            ? `J${j.numeroJour}`
            : `jour id=${j.jourId}`;
          return `${nom} = ${j.nbTours ?? 0}`;
        })
        .join(', ');
      const detailPoules = poules
        .map(
          (g) =>
            `${g.nom} : ${g.places.length} équipes → ${nombreTours(g.places.length)} tours`,
        )
        .join(' ; ');
      erreurs.push(
        `Phase "${phase.nom}" : ${controle.totalSaisi} tours saisis (${detailJours}) pour ${totalTours} tours de poule (${detailPoules})`,
      );
    }
    return erreurs;
  }
}

/** Poule : groupe en championnat de plus de 2 places (un groupe à 2 places est un match unique). */
function estPoule(groupe: FormatGroupe): boolean {
  return mecaniqueGroupe(groupe) !== 'MATCH_UNIQUE' && groupe.places.length > 2;
}
