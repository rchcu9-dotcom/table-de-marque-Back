import { Injectable } from '@nestjs/common';
import { ContexteVerification } from './verification-planning.service';
import { cleElement, dateParis, hhmm } from './violations-libelles';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import {
  ActiviteGeneree,
  SimulationResult,
} from '../../domain/entities/simulation-result.entity';
import {
  ElementPlanning,
  ViolationPlanning,
  ViolationType,
} from '../../domain/entities/violation-planning.entity';

/**
 * Suggestions de correction d'une violation (spec planning-violations-5,
 * K2 à K5) : candidats chiffrés, vérifiés à blanc, filtrés. Fonctions pures :
 * ni Nest (hors décorateur), ni cache ; la vérification est injectée.
 */

/** Même format que `CibleAjustement` côté front (feature 4). */
export type CibleSuggestion =
  | { kind: 'match'; numMatch: number }
  | { kind: 'activite'; creneauId: number; equipeRef: string };

export type SuggestionCorrection = {
  /** `${clé de la cible}:${décalage signé}` */
  id: string;
  libelle: string;
  cible: CibleSuggestion;
  /** Nouveau début de l'élément (à passer aux routes d'ajustement de la feature 4). */
  nouvelleHeure: Date;
  /** Décalage signé en minutes (négatif = avancer). */
  decalageMin: number;
  delta: {
    avant: number;
    apres: number;
    bloquantesAvant: number;
    bloquantesApres: number;
  };
};

export type ModifSimulation = {
  matches?: MatchGenere[];
  activites?: ActiviteGeneree[];
};

/** Types pour lesquels des suggestions sont calculées (spec §2 ; les autres : §6). */
export const TYPES_AVEC_SUGGESTIONS: readonly ViolationType[] = [
  'DELAI',
  'CHEVAUCHEMENT',
];

/** Au plus deux corrections proposées (spec §2). */
const MAX_SUGGESTIONS = 2;
const MIN = 60_000;

/** Arrondi aux 5 min supérieures : 32 → 35, 35 → 35, 1 → 5, 0 → 0. */
export function arrondi5Superieur(min: number): number {
  return Math.max(0, Math.ceil(min / 5) * 5);
}

/** Clé de la matrice des délais : `'match'` ou l'id d'activité. */
function cleMatrice(e: ElementPlanning): string | null {
  if (e.kind === 'match') return 'match';
  if (e.kind === 'activite') return String(e.activiteId);
  return null;
}

function bloquantes(violations: ViolationPlanning[]): number {
  return violations.filter((v) => v.gravite === 'bloquante').length;
}

/** Copie d'un match avec un nouveau début (tous les champs recopiés, cf. O14). */
function matchAvecDebut(m: MatchGenere, debut: Date): MatchGenere {
  return new MatchGenere(
    m.numMatch,
    m.jour,
    m.matchCase,
    m.equipe1Ref,
    m.equipe1Nom,
    m.equipe2Ref,
    m.equipe2Nom,
    debut,
    m.dureeMin,
    m.is3v3,
    m.poule,
    m.phase,
    m.refVainqueurProduit,
    m.groupeId,
    m.refPerdantProduit,
    m.patinoire,
  );
}

type Candidat = {
  cible: CibleSuggestion;
  debutOrigine: Date;
  nouvelleHeure: Date;
  decalageMin: number;
  modif: ModifSimulation;
  libelle: string;
};

@Injectable()
export class SuggestionsCorrectionService {
  suggerer(
    simulation: SimulationResult,
    violation: ViolationPlanning,
    contexte: ContexteVerification,
    verifier: (modif: ModifSimulation) => ViolationPlanning[],
  ): SuggestionCorrection[] {
    if (!TYPES_AVEC_SUGGESTIONS.includes(violation.type)) return [];
    if (violation.elements.length !== 2 || violation.equipe == null) return [];

    const decalage = arrondi5Superieur(this.deficit(violation, contexte));
    if (decalage === 0) return [];

    const avantDetail = simulation.violationsDetail ?? [];
    const avant = simulation.violations.length;
    const bloquantesAvant = bloquantes(avantDetail);

    const suggestions: SuggestionCorrection[] = [];
    for (const candidat of this.candidats(simulation, violation, decalage)) {
      if (suggestions.length >= MAX_SUGGESTIONS) break;
      const apres = verifier(candidat.modif);
      const bloquantesApres = bloquantes(apres);
      if (
        !this.resolue(violation, apres) ||
        bloquantesApres > bloquantesAvant
      ) {
        continue;
      }
      suggestions.push({
        id: `${this.cleCible(candidat.cible)}:${candidat.decalageMin}`,
        libelle: candidat.libelle,
        cible: candidat.cible,
        nouvelleHeure: candidat.nouvelleHeure,
        decalageMin: candidat.decalageMin,
        delta: { avant, apres: apres.length, bloquantesAvant, bloquantesApres },
      });
    }
    return suggestions;
  }

  /**
   * Déficit à combler (K3) : `manqueMin` pour un délai ; pour un
   * chevauchement, la durée du chevauchement plus le délai exigé entre les
   * deux éléments, pour ne pas le transformer en délai insuffisant.
   */
  private deficit(
    violation: ViolationPlanning,
    contexte: ContexteVerification,
  ): number {
    const manque = violation.manqueMin ?? 0;
    if (violation.type !== 'CHEVAUCHEMENT') return manque;
    const [prec, suiv] = violation.elements;
    const de = cleMatrice(prec);
    const vers = cleMatrice(suiv);
    const exige =
      de != null && vers != null
        ? (contexte.delaiMinActivite?.[de]?.[vers] ?? 0)
        : 0;
    return manque + exige;
  }

  /**
   * Candidats dans l'ordre de la spec (K3) : l'activité de la paire (la
   * seconde, puis la première), puis le match (le second s'il y en a deux),
   * chacun éloigné de l'autre élément. Écartés d'emblée : changement de jour,
   * patinoire connue occupée.
   */
  private candidats(
    simulation: SimulationResult,
    violation: ViolationPlanning,
    decalage: number,
  ): Candidat[] {
    const positions = violation.elements.map((e, pos) => ({ e, pos }));
    const activites = positions
      .filter((p) => p.e.kind === 'activite')
      .reverse();
    const matchs = positions.filter((p) => p.e.kind === 'match');
    const matchsRetenus = matchs.length === 2 ? [matchs[1]] : matchs;

    const candidats: Candidat[] = [];
    for (const { e, pos } of [...activites, ...matchsRetenus]) {
      // Éloigner de l'autre élément : le précédent avance, le suivant recule.
      const decalageMin = pos === 0 ? -decalage : decalage;
      const candidat =
        e.kind === 'activite'
          ? this.candidatActivite(simulation, violation, e, decalageMin)
          : e.kind === 'match'
            ? this.candidatMatch(simulation, e, decalageMin)
            : null;
      if (candidat) candidats.push(candidat);
    }
    return candidats;
  }

  private candidatActivite(
    simulation: SimulationResult,
    violation: ViolationPlanning,
    e: Extract<ElementPlanning, { kind: 'activite' }>,
    decalageMin: number,
  ): Candidat | null {
    const index = simulation.activites.findIndex(
      (a) => a.creneauId === e.creneauId && a.equipeRef === e.equipeRef,
    );
    if (index === -1) return null;
    const original = simulation.activites[index];
    const nouvelleHeure = new Date(
      original.debut.getTime() + decalageMin * MIN,
    );
    // Même règle que l'ajustement d'une activité (feature 4, J4) : jour inchangé.
    if (dateParis(nouvelleHeure) !== dateParis(original.debut)) return null;

    const activites = [...simulation.activites];
    activites[index] = {
      ...original,
      debut: nouvelleHeure,
      fin: new Date(original.fin.getTime() + decalageMin * MIN),
    };
    const equipe =
      violation.equipe?.ref === original.equipeRef
        ? violation.equipe.nom
        : original.equipeNom;
    return {
      cible: {
        kind: 'activite',
        creneauId: original.creneauId,
        equipeRef: original.equipeRef,
      },
      debutOrigine: original.debut,
      nouvelleHeure,
      decalageMin,
      modif: { activites },
      libelle: `${this.verbe(decalageMin)} le ${original.activiteLabel} de ${equipe} de ${Math.abs(decalageMin)} min (${hhmm(original.debut)} → ${hhmm(nouvelleHeure)})`,
    };
  }

  private candidatMatch(
    simulation: SimulationResult,
    e: Extract<ElementPlanning, { kind: 'match' }>,
    decalageMin: number,
  ): Candidat | null {
    const index = simulation.matches.findIndex(
      (m) => m.numMatch === e.numMatch,
    );
    if (index === -1) return null;
    const original = simulation.matches[index];
    const nouvelleHeure = new Date(
      original.dateHeure.getTime() + decalageMin * MIN,
    );
    if (dateParis(nouvelleHeure) !== dateParis(original.dateHeure)) return null;
    if (!this.patinoireLibre(simulation, original, nouvelleHeure)) return null;

    const matches = [...simulation.matches];
    matches[index] = matchAvecDebut(original, nouvelleHeure);
    return {
      cible: { kind: 'match', numMatch: original.numMatch },
      debutOrigine: original.dateHeure,
      nouvelleHeure,
      decalageMin,
      modif: { matches },
      libelle: `${this.verbe(decalageMin)} le match n°${original.numMatch} (${original.equipe1Nom} – ${original.equipe2Nom}) de ${Math.abs(decalageMin)} min (${hhmm(original.dateHeure)} → ${hhmm(nouvelleHeure)})`,
    };
  }

  /**
   * Spec §3 : un match ne se déplace que si sa patinoire est libre à la
   * nouvelle heure (autres matchs et surfaçages de la même patinoire, même
   * jour). Patinoire inconnue : laissé au filtre des bloquantes (K4).
   */
  private patinoireLibre(
    simulation: SimulationResult,
    match: MatchGenere,
    debut: Date,
  ): boolean {
    if (match.patinoire == null) return true;
    const d = debut.getTime();
    const f = d + match.dureeMin * MIN;
    const chevauche = (debutB: number, finB: number) => d < finB && debutB < f;
    const matchOccupe = simulation.matches.some(
      (m) =>
        m.numMatch !== match.numMatch &&
        m.jour === match.jour &&
        m.patinoire === match.patinoire &&
        chevauche(
          m.dateHeure.getTime(),
          m.dateHeure.getTime() + m.dureeMin * MIN,
        ),
    );
    const surfacageOccupe = (simulation.surfacages ?? []).some(
      (s) =>
        s.jour === match.jour &&
        s.patinoire === match.patinoire &&
        chevauche(s.debut.getTime(), s.debut.getTime() + s.dureeMin * MIN),
    );
    return !matchOccupe && !surfacageOccupe;
  }

  /**
   * Résolue (K4) : plus aucune violation DELAI ou CHEVAUCHEMENT de la même
   * équipe sur la même paire d'éléments (pas seulement le même id : un
   * chevauchement devenu délai insuffisant n'est pas résolu).
   */
  private resolue(
    violation: ViolationPlanning,
    apres: ViolationPlanning[],
  ): boolean {
    const paire = new Set(violation.elements.map(cleElement));
    return !apres.some(
      (v) =>
        TYPES_AVEC_SUGGESTIONS.includes(v.type) &&
        v.equipe?.ref === violation.equipe?.ref &&
        v.elements.length === paire.size &&
        v.elements.every((e) => paire.has(cleElement(e))),
    );
  }

  private verbe(decalageMin: number): string {
    return decalageMin < 0 ? 'Avancer' : 'Retarder';
  }

  private cleCible(c: CibleSuggestion): string {
    return c.kind === 'match'
      ? `m:${c.numMatch}`
      : `a:${c.creneauId}:${c.equipeRef}`;
  }
}
