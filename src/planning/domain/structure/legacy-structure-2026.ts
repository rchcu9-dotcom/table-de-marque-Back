import { dateParis, heureParis, isoParis } from './heure-paris';
import {
  ActiviteStructure,
  codeJour,
  codesJoursOrdonnes,
  CreneauActivitePublic,
  JourStructure,
  jourDeDate,
  libelleJourDeDate,
  PhaseStructure,
} from './structure-commun';

/**
 * Repli legacy de l'édition 2026 (Arch D4) : archive saisie avant le
 * catalogue d'activités et le graphe de format. Ne sert que si l'édition n'a
 * **ni créneau affecté ni graphe**. Seul endroit où les colonnes
 * `ta_classement.REPAS_SAMEDI/DIMANCHE/LUNDI` et `CHALLENGE_SAMEDI` et les
 * constantes 2026 servent à l'affichage du planning.
 */

export type LegacyEquipe = {
  id: number;
  nom: string;
  /** REPAS_SAMEDI, REPAS_DIMANCHE, REPAS_LUNDI (instants, null si vide). */
  repas: (Date | null)[];
  challenge: Date | null;
};

export type LegacyEntree = {
  equipes: LegacyEquipe[];
  matchs: { numMatch: number; dateHeure: Date }[];
};

export const DUREES_LEGACY = {
  challengeMin: 40,
  repasMin: 45,
  match3v3Min: 30,
} as const;

/** Durée retenue pour borner l'axe horaire des jours legacy (début du dernier match + 30 min). */
const DUREE_MATCH_AXE_MIN = 30;

export const ACTIVITE_REPAS_LEGACY = { id: -1, label: 'Repas' } as const;
export const ACTIVITE_CHALLENGE_LEGACY = {
  id: -2,
  label: 'Challenge',
} as const;

const MIN = 60_000;

type Plage = { debut: Date; fin: Date };

function plages(l: LegacyEntree): Plage[] {
  const out: Plage[] = l.matchs.map((m) => ({
    debut: m.dateHeure,
    fin: new Date(m.dateHeure.getTime() + DUREE_MATCH_AXE_MIN * MIN),
  }));
  for (const e of l.equipes) {
    for (const r of e.repas) {
      if (r)
        out.push({
          debut: r,
          fin: new Date(r.getTime() + DUREES_LEGACY.repasMin * MIN),
        });
    }
    if (e.challenge)
      out.push({
        debut: e.challenge,
        fin: new Date(e.challenge.getTime() + DUREES_LEGACY.challengeMin * MIN),
      });
  }
  return out;
}

/**
 * Jours = dates distinctes (Paris) des matchs et des activités legacy,
 * numérotés J1, J2… dans l'ordre ; heures = première et dernière plage du jour.
 */
export function joursLegacy(l: LegacyEntree): JourStructure[] {
  const parDate = new Map<string, Plage[]>();
  for (const p of plages(l)) {
    const d = dateParis(p.debut);
    parDate.set(d, [...(parDate.get(d) ?? []), p]);
  }
  return [...parDate.keys()].sort().map((date, i) => {
    const ps = parDate.get(date)!;
    const debut = ps.reduce(
      (min, p) => (p.debut < min ? p.debut : min),
      ps[0].debut,
    );
    const fin = ps.reduce((max, p) => (p.fin > max ? p.fin : max), ps[0].fin);
    return {
      code: codeJour(i + 1),
      numero: i + 1,
      date,
      libelle: libelleJourDeDate(date),
      heureDebut: heureParis(debut),
      // Une plage qui déborde sur le lendemain est bornée à 23:59.
      heureFin: dateParis(fin) === date ? heureParis(fin) : '23:59',
      typeJournee: 'MIXTE',
    };
  });
}

function joursDe(dates: Date[], jours: JourStructure[]): string[] {
  const codes = new Set<string>();
  for (const d of dates) {
    const code = jourDeDate(jours, dateParis(d));
    if (code) codes.add(code);
  }
  return codesJoursOrdonnes(jours, codes);
}

/** Activités synthétiques « Challenge » (-2) et « Repas » (-1), présentes seulement si renseignées. */
export function activitesLegacy(
  l: LegacyEntree,
  jours: JourStructure[],
): ActiviteStructure[] {
  const repas = l.equipes.flatMap((e) =>
    e.repas.filter((r): r is Date => r != null),
  );
  const challenges = l.equipes
    .map((e) => e.challenge)
    .filter((c): c is Date => c != null);
  const out: ActiviteStructure[] = [];
  if (challenges.length > 0) {
    out.push({
      ...ACTIVITE_CHALLENGE_LEGACY,
      dureeParEquipeMin: DUREES_LEGACY.challengeMin,
      jours: joursDe(challenges, jours),
    });
  }
  if (repas.length > 0) {
    out.push({
      ...ACTIVITE_REPAS_LEGACY,
      dureeParEquipeMin: DUREES_LEGACY.repasMin,
      jours: joursDe(repas, jours),
    });
  }
  return out;
}

function creneau(
  id: number,
  activite: { id: number; label: string },
  debut: Date,
  dureeMin: number,
  equipe: LegacyEquipe,
  jours: JourStructure[],
): CreneauActivitePublic | null {
  const jour = jourDeDate(jours, dateParis(debut));
  if (!jour) return null;
  return {
    id,
    activiteId: activite.id,
    activiteLabel: activite.label,
    jour,
    debut: isoParis(debut),
    fin: isoParis(new Date(debut.getTime() + dureeMin * MIN)),
    equipeId: equipe.id,
    equipeNom: equipe.nom,
  };
}

/**
 * Créneaux reconstruits depuis les colonnes legacy. Ids synthétiques
 * négatifs et stables : -(equipeId × 10 + rang), rang 1-3 = repas, 4 = challenge.
 */
export function creneauxLegacy(
  l: LegacyEntree,
  jours: JourStructure[],
): CreneauActivitePublic[] {
  const out: CreneauActivitePublic[] = [];
  for (const e of l.equipes) {
    e.repas.forEach((r, i) => {
      if (!r) return;
      const c = creneau(
        -(e.id * 10 + i + 1),
        ACTIVITE_REPAS_LEGACY,
        r,
        DUREES_LEGACY.repasMin,
        e,
        jours,
      );
      if (c) out.push(c);
    });
    if (e.challenge) {
      const c = creneau(
        -(e.id * 10 + 4),
        ACTIVITE_CHALLENGE_LEGACY,
        e.challenge,
        DUREES_LEGACY.challengeMin,
        e,
        jours,
      );
      if (c) out.push(c);
    }
  }
  return out;
}

const POULES = (codes: string[], nom: (c: string) => string) =>
  codes.map((code, i) => ({
    id: -(i + 1),
    nom: nom(code),
    ordre: i + 1,
    code,
    // Spec tournoi-5v5-selon-formule-sportive (A3) : pas de nature en legacy.
    nature: null,
    formule: null,
    nbPlaces: null,
    placeMin: null,
    placeMax: null,
  }));

/**
 * Phases 2026 (mêmes regroupements que `PHASE_BY_JOUR_POULE`) : Brassage
 * A-D (J1), Qualification Or E-F / Argent G-H (J2), Finales carrés I-L (J3).
 * Ids négatifs : ce ne sont pas des lignes du graphe.
 */
export function phasesLegacy(): PhaseStructure[] {
  const decaler = (groupes: ReturnType<typeof POULES>, base: number) =>
    groupes.map((g) => ({ ...g, id: g.id - base }));
  return [
    {
      id: -1,
      nom: 'Brassage',
      ordre: 1,
      jours: ['J1'],
      groupes: POULES(['A', 'B', 'C', 'D'], (c) => `Poule ${c}`),
    },
    {
      id: -2,
      nom: 'Qualification',
      ordre: 2,
      jours: ['J2'],
      groupes: decaler(
        POULES(['E', 'F', 'G', 'H'], (c) =>
          c === 'E' || c === 'F' ? `Or ${c}` : `Argent ${c}`,
        ),
        10,
      ),
    },
    {
      id: -3,
      nom: 'Finales',
      ordre: 3,
      jours: ['J3'],
      groupes: decaler(
        POULES(['I', 'J', 'K', 'L'], (c) => `Carré ${c}`),
        20,
      ),
    },
  ];
}
