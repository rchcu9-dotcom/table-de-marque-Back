import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { ActiviteGeneree } from '../../domain/entities/simulation-result.entity';
import {
  ElementPlanning,
  GRAVITE_PAR_TYPE,
  ViolationPlanning,
  ViolationType,
} from '../../domain/entities/violation-planning.entity';

/**
 * Rédaction des violations du planning (spec planning-violations-2) :
 * fonctions pures, sans Nest ni règle de vérification. Les règles restent
 * dans `VerificationPlanningService` ; ce module ne fait que nommer, formater
 * et trier.
 */

const HEURE_PARIS = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  hour: '2-digit',
  minute: '2-digit',
});

const DATE_PARIS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Heure HH:MM à Paris (heure du tournoi), quel que soit le fuseau du serveur. */
export function hhmm(date: Date): string {
  return HEURE_PARIS.format(date);
}

/** Date calendaire 'YYYY-MM-DD' à Paris. */
export function dateParis(date: Date): string {
  return DATE_PARIS.format(date);
}

/** Élément du planning d'une équipe, enrichi pour la rédaction (M1). */
export type ElementEquipe =
  | {
      kind: 'match';
      ref: string;
      cleMatrice: 'match';
      debut: Date;
      fin: Date;
      numMatch: number;
      jour: number;
      adversaireRef: string;
      patinoire: number | null;
    }
  | {
      kind: 'activite';
      ref: string;
      cleMatrice: string;
      debut: Date;
      fin: Date;
      activiteId: number;
      label: string;
      creneauId: number;
    };

function nonVide(valeur: string | null | undefined): string | null {
  return valeur != null && valeur.trim() !== '' ? valeur : null;
}

/**
 * Résolution des noms en un seul point (M2). Équipe : nom de
 * `EquipeSimulation`, sinon nom porté par un match ou une activité (libellé
 * des placeholders, ex. « 1er Poule A »), sinon la ref brute.
 */
export class ResolveurNoms {
  private readonly nomParRef = new Map<string, string>();
  private readonly nomsGroupes: Map<number, string>;

  constructor(input: {
    equipes: EquipeSimulation[];
    matches: MatchGenere[];
    activites: ActiviteGeneree[];
    nomsGroupes?: Map<number, string>;
  }) {
    const retenir = (ref: string, nom: string | null | undefined) => {
      const n = nonVide(nom);
      if (n != null && !this.nomParRef.has(ref)) this.nomParRef.set(ref, n);
    };
    for (const e of input.equipes) retenir(e.ref, e.nom);
    for (const m of input.matches) {
      retenir(m.equipe1Ref, m.equipe1Nom);
      retenir(m.equipe2Ref, m.equipe2Nom);
    }
    for (const a of input.activites) retenir(a.equipeRef, a.equipeNom);
    this.nomsGroupes = input.nomsGroupes ?? new Map<number, string>();
  }

  equipe(ref: string): string {
    return this.nomParRef.get(ref) ?? ref;
  }

  /** « Poule A » entre guillemets français si le nom est connu, sinon l'id. */
  groupe(groupeId: number): string {
    const nom = nonVide(this.nomsGroupes.get(groupeId));
    return nom != null ? `« ${nom} »` : String(groupeId);
  }
}

export function libelleActivite(
  label: string | null | undefined,
  activiteId: number,
): string {
  return nonVide(label) ?? `Activité n°${activiteId}`;
}

/** `Repas (11:15–11:47)` / `match n°14 contre Évry (12:00)` (M4). */
export function libelleElement(
  e: ElementEquipe,
  noms: ResolveurNoms,
  mode: 'plage' | 'debut',
): string {
  const horaire =
    mode === 'plage' ? `${hhmm(e.debut)}–${hhmm(e.fin)}` : hhmm(e.debut);
  const nom =
    e.kind === 'match'
      ? `match n°${e.numMatch} contre ${noms.equipe(e.adversaireRef)}`
      : libelleActivite(e.label, e.activiteId);
  return `${nom} (${horaire})`;
}

/**
 * Jour d'une violation par équipe (M3) : jour du premier match de la paire,
 * sinon jour dont la date est la date calendaire (Paris) du début du premier
 * élément, sinon null (segment « — J<n> » omis).
 */
export function jourDePaire(
  a: ElementEquipe,
  b: ElementEquipe,
  jours: InscEditionJour[],
): number | null {
  const match = [a, b].find((e) => e.kind === 'match');
  if (match && match.kind === 'match') return match.jour;
  const date = dateParis(a.debut);
  const jour = jours.find((j) => j.date.toISOString().slice(0, 10) === date);
  return jour?.numeroJour ?? null;
}

function entete(equipe: string, jour: number | null): string {
  return jour != null ? `${equipe} — J${jour} : ` : `${equipe} : `;
}

/** `{équipe} — J{n} : {précédent} puis {suivant} : {écart} min d'écart, {exigé} min exigées (il manque {manque} min)` */
export function messageDelai(p: {
  equipe: string;
  jour: number | null;
  precedent: string;
  suivant: string;
  ecartMin: number;
  exigeMin: number;
}): string {
  return `${entete(p.equipe, p.jour)}${p.precedent} puis ${p.suivant} : ${p.ecartMin} min d'écart, ${p.exigeMin} min exigées (il manque ${p.exigeMin - p.ecartMin} min)`;
}

/** `{équipe} — J{n} : {précédent} chevauche {suivant} de {durée} min` */
export function messageChevauchement(p: {
  equipe: string;
  jour: number | null;
  precedent: string;
  suivant: string;
  dureeMin: number;
}): string {
  return `${entete(p.equipe, p.jour)}${p.precedent} chevauche ${p.suivant} de ${p.dureeMin} min`;
}

/**
 * Spec planning-repas-j2-conflits-phases-finales (R1) :
 * `{équipe} — J{n} : Repas (12:45–13:25) peut tomber pendant un match selon le classement :
 * match n°113 (12:28), match n°114 (13:01)`
 */
export function messageConflitPossible(p: {
  equipe: string;
  jour: number | null;
  activite: string;
  matchs: { numMatch: number; debut: Date }[];
}): string {
  const liste = p.matchs
    .map((m) => `match n°${m.numMatch} (${hhmm(m.debut)})`)
    .join(', ');
  return `${entete(p.equipe, p.jour)}${p.activite} peut tomber pendant un match selon le classement : ${liste}`;
}

/**
 * Violation avant tri (M5) : la violation structurée (spec
 * planning-violations-3, S2) et ses clés de tri, calculées par règle comme en
 * feature 2 et non exposées.
 */
export type ViolationBrute = {
  violation: ViolationPlanning;
  /** 0 = globale (équipes fictives, en tête), 1 = les autres. */
  rang: 0 | 1;
  debutMs: number | null;
};

/**
 * Clé d'un élément du planning (S5), identique côté front
 * (`front/src/utils/violationsPlanning.ts`) : relie une violation aux barres
 * du Gantt. Un match a la même clé sur ses lignes d'équipe et de glace.
 */
export function cleElement(e: ElementPlanning): string {
  switch (e.kind) {
    case 'match':
      return `m:${e.numMatch}`;
    case 'activite':
      return `a:${e.creneauId}:${e.equipeRef}`;
    case 'surfacage':
      return `s:${e.jour}:${e.patinoire}:${e.debut.toISOString()}`;
  }
}

/** Identifiant stable et lisible d'une violation (S5). */
export function idViolation(
  type: ViolationType,
  equipeRef: string | null,
  elements: ElementPlanning[],
  suffixe?: string,
): string {
  const base = `${type}:${equipeRef ?? '-'}:${elements.map(cleElement).join('+')}`;
  return suffixe ? `${base}:${suffixe}` : base;
}

/** Élément d'une équipe (rédaction) → élément exposé de la violation (S3). */
export function versElementPlanning(e: ElementEquipe): ElementPlanning {
  return e.kind === 'match'
    ? {
        kind: 'match',
        numMatch: e.numMatch,
        debut: e.debut,
        fin: e.fin,
        patinoire: e.patinoire,
      }
    : {
        kind: 'activite',
        activiteId: e.activiteId,
        label: e.label,
        creneauId: e.creneauId,
        equipeRef: e.ref,
        debut: e.debut,
        fin: e.fin,
      };
}

/** Construit une violation structurée ; la gravité découle du type (S1). */
export function construireViolation(p: {
  type: ViolationType;
  jour: number | null;
  equipe: { ref: string; nom: string } | null;
  elements: ElementPlanning[];
  exigeMin?: number | null;
  constateMin?: number | null;
  manqueMin?: number | null;
  message: string;
  suffixeId?: string;
}): ViolationPlanning {
  return {
    id: idViolation(p.type, p.equipe?.ref ?? null, p.elements, p.suffixeId),
    type: p.type,
    gravite: GRAVITE_PAR_TYPE[p.type],
    jour: p.jour,
    equipe: p.equipe,
    elements: p.elements,
    exigeMin: p.exigeMin ?? null,
    constateMin: p.constateMin ?? null,
    manqueMin: p.manqueMin ?? null,
    message: p.message,
  };
}

function comparerNullsEnDernier<T>(
  a: T | null,
  b: T | null,
  comparer: (x: T, y: T) => number,
): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return comparer(a, b);
}

/**
 * Tri (M5) : rang, jour, heure de début, nom d'équipe (ordre français), puis
 * message pour un ordre stable et déterministe.
 */
export function trierViolations(
  violations: ViolationBrute[],
): ViolationPlanning[] {
  return [...violations]
    .sort(
      (a, b) =>
        a.rang - b.rang ||
        comparerNullsEnDernier(
          a.violation.jour,
          b.violation.jour,
          (x, y) => x - y,
        ) ||
        comparerNullsEnDernier(a.debutMs, b.debutMs, (x, y) => x - y) ||
        comparerNullsEnDernier(
          a.violation.equipe?.nom ?? null,
          b.violation.equipe?.nom ?? null,
          (x, y) => x.localeCompare(y, 'fr'),
        ) ||
        a.violation.message.localeCompare(b.violation.message, 'fr') ||
        // Homonymes (S6) : deux violations de même texte, ordre déterministe.
        a.violation.id.localeCompare(b.violation.id),
    )
    .map((v) => v.violation);
}
