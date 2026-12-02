/**
 * Fixture « agenda 2027 » des critères d'acceptation de la spec
 * docs/specs/tdm-validation-resultat-et-impact.md §4 (architecture A7).
 *
 * - Poules A et B, 6 équipes chacune, round-robin J1 (15 matchs par poule) :
 *   Poule B = N°1 à 14 et N°30 (dernier match de B), Poule A = N°15 à 29
 *   (N°29 = dernier match de la Poule A).
 * - Poule C (3 équipes) incomplète : N°50 à 52.
 * - J2 : les N°31 à 36 sont alimentés par les rangs 1 à 6 des poules A et B,
 *   tous croisés A/B ; N°37 = 1er/2e Poule C (incomplète), N°38 = vainqueurs
 *   des N°31 et 32 (non joués) : ils restent en attente.
 * - J3 : demi-finale N°41 (équipes connues) alimentant la finale N°43
 *   (VAINQUEUR) et la petite finale N°42 (PERDANT) ; N°44 = une finale sans
 *   aval ; N°45 = un match de carré J3 (avec poule, égalité admise).
 *
 * Résultat de poule déterministe et sans égalité : l'équipe d'indice le plus
 * petit gagne toujours 3-1 (rangs 1 à 6 = ordre de déclaration).
 */
import type { PlanningSlotRole } from '@/planning/domain/entities/planning-match-slot.entity';

export const EDITION_ID = 2027;

export type EquipeFixture = { id: number; nom: string; poule: string };

export const POULES: Record<string, EquipeFixture[]> = {
  A: ['Rennes', 'Brest', 'Nantes', 'Vannes', 'Lorient', 'Quimper'].map((nom, i) => ({ id: 1 + i, nom, poule: 'A' })),
  B: ['Angers', 'Laval', 'Le Mans', 'Tours', 'Cholet', 'Saumur'].map((nom, i) => ({ id: 7 + i, nom, poule: 'B' })),
  C: ['Caen', 'Rouen', 'Cherbourg'].map((nom, i) => ({ id: 13 + i, nom, poule: 'C' })),
};

export const TOUTES_EQUIPES: EquipeFixture[] = Object.values(POULES).flat();

export type LigneTaMatch = {
  numMatch: number;
  jour: 'J1' | 'J2' | 'J3';
  phase: 'brassage' | 'qualification' | 'finales';
  pouleCode: string | null;
  equipeId1: number | null;
  equipe1Nom: string;
  equipeId2: number | null;
  equipe2Nom: string;
  score1: number | null;
  score2: number | null;
  etat: string;
};

export type SlotFixture = {
  id: number;
  numMatch: number;
  cote: 1 | 2;
  ref: string;
  libellePlaceholder: string;
  numMatchSource: number | null;
  pouleCode: string | null;
  rangPoule: number | null;
  role: PlanningSlotRole;
};

function roundRobin(equipes: EquipeFixture[]): [EquipeFixture, EquipeFixture][] {
  const paires: [EquipeFixture, EquipeFixture][] = [];
  for (let i = 0; i < equipes.length; i++)
    for (let j = i + 1; j < equipes.length; j++) paires.push([equipes[i], equipes[j]]);
  return paires;
}

function match(
  numMatch: number,
  jour: LigneTaMatch['jour'],
  phase: LigneTaMatch['phase'],
  pouleCode: string | null,
  e1: EquipeFixture | string,
  e2: EquipeFixture | string,
): LigneTaMatch {
  const id = (e: EquipeFixture | string) => (typeof e === 'string' ? null : e.id);
  const nom = (e: EquipeFixture | string) => (typeof e === 'string' ? e : e.nom);
  return {
    numMatch,
    jour,
    phase,
    pouleCode,
    equipeId1: id(e1),
    equipe1Nom: nom(e1),
    equipeId2: id(e2),
    equipe2Nom: nom(e2),
    score1: null,
    score2: null,
    etat: '',
  };
}

const RANG = ['1er', '2e', '3e', '4e', '5e', '6e'];
const libelleRang = (rang: number, poule: string) => `${RANG[rang - 1]} Poule ${poule}`;

/** N°31 à 36 : [rang A, rang B] par côté, tous croisés A/B. */
export const PLACES_31_36: { numMatch: number; cote1: [string, number]; cote2: [string, number] }[] = [
  { numMatch: 31, cote1: ['A', 1], cote2: ['B', 2] },
  { numMatch: 32, cote1: ['B', 1], cote2: ['A', 2] },
  { numMatch: 33, cote1: ['A', 3], cote2: ['B', 4] },
  { numMatch: 34, cote1: ['B', 3], cote2: ['A', 4] },
  { numMatch: 35, cote1: ['A', 5], cote2: ['B', 6] },
  { numMatch: 36, cote1: ['B', 5], cote2: ['A', 6] },
];

/** Construit un état neuf (TA_MATCHS + slots) : à rappeler avant chaque test. */
export function construireAgenda2027(): { matchs: LigneTaMatch[]; slots: SlotFixture[] } {
  const matchs: LigneTaMatch[] = [];
  const pairesB = roundRobin(POULES.B);
  pairesB.forEach(([a, b], i) => matchs.push(match(i < 14 ? 1 + i : 30, 'J1', 'brassage', 'B', a, b)));
  roundRobin(POULES.A).forEach(([a, b], i) => matchs.push(match(15 + i, 'J1', 'brassage', 'A', a, b)));
  roundRobin(POULES.C).forEach(([a, b], i) => matchs.push(match(50 + i, 'J1', 'brassage', 'C', a, b)));

  const slots: SlotFixture[] = [];
  let id = 1;
  const slotPoule = (numMatch: number, cote: 1 | 2, poule: string, rang: number) =>
    slots.push({
      id: id++,
      numMatch,
      cote,
      ref: `placeholder:poule-${poule}-rang-${rang}`,
      libellePlaceholder: libelleRang(rang, poule),
      numMatchSource: null,
      pouleCode: poule,
      rangPoule: rang,
      role: 'VAINQUEUR',
    });
  const slotSource = (numMatch: number, cote: 1 | 2, source: number, role: PlanningSlotRole) =>
    slots.push({
      id: id++,
      numMatch,
      cote,
      ref: `placeholder:${role === 'VAINQUEUR' ? 'vainqueur' : 'perdant'}-${source}`,
      libellePlaceholder: `${role === 'VAINQUEUR' ? 'Vainqueur' : 'Perdant'} N°${source}`,
      numMatchSource: source,
      pouleCode: null,
      rangPoule: null,
      role,
    });

  for (const p of PLACES_31_36) {
    matchs.push(match(p.numMatch, 'J2', 'qualification', null, libelleRang(p.cote1[1], p.cote1[0]), libelleRang(p.cote2[1], p.cote2[0])));
    slotPoule(p.numMatch, 1, p.cote1[0], p.cote1[1]);
    slotPoule(p.numMatch, 2, p.cote2[0], p.cote2[1]);
  }
  matchs.push(match(37, 'J2', 'qualification', null, libelleRang(1, 'C'), libelleRang(2, 'C')));
  slotPoule(37, 1, 'C', 1);
  slotPoule(37, 2, 'C', 2);
  matchs.push(match(38, 'J2', 'qualification', null, 'Vainqueur N°31', 'Vainqueur N°32'));
  slotSource(38, 1, 31, 'VAINQUEUR');
  slotSource(38, 2, 32, 'VAINQUEUR');

  matchs.push(match(41, 'J3', 'finales', null, POULES.A[0], POULES.B[0]));
  matchs.push(match(42, 'J3', 'finales', null, 'Perdant N°41', POULES.A[1]));
  slotSource(42, 1, 41, 'PERDANT');
  matchs.push(match(43, 'J3', 'finales', null, 'Vainqueur N°41', POULES.B[1]));
  slotSource(43, 1, 41, 'VAINQUEUR');
  matchs.push(match(44, 'J3', 'finales', null, POULES.A[2], POULES.B[2]));
  matchs.push(match(45, 'J3', 'finales', 'I', POULES.A[3], POULES.B[3]));

  return { matchs, slots };
}

/** Score déterministe d'un match de poule : l'équipe déclarée la première gagne 3-1. */
export function scorePoule(m: LigneTaMatch, equipes = TOUTES_EQUIPES): [number, number] {
  const idx = (id: number | null) => equipes.findIndex((e) => e.id === id);
  return idx(m.equipeId1) < idx(m.equipeId2) ? [3, 1] : [1, 3];
}
