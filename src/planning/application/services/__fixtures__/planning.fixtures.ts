import { EquipeSimulation } from '../../../domain/entities/equipe-simulation.entity';
import { InscEditionJour } from '../../../domain/entities/inscription-edition-jour.entity';
import { MatchGenere } from '../../../domain/entities/match-genere.entity';
import { ParametresSportifs } from '../../../domain/entities/parametres-sportifs.entity';
import { ActiviteCatalogue } from '../../../domain/entities/activite-catalogue.entity';
import { CreneauActivite } from '../../../domain/entities/creneau-activite.entity';
import { CreneauActiviteStatut } from '../../../domain/enums/creneau-activite-statut.enum';
import {
  ActiviteGeneree,
  SimulationResult,
} from '../../../domain/entities/simulation-result.entity';
import { FormatPhaseFinale } from '../../../domain/enums/format-phase-finale.enum';
import { FormatGraphe } from '../../../domain/entities/format/format-graphe.entity';
import { FormatGroupe } from '../../../domain/entities/format/format-groupe.entity';
import { FormatPhase } from '../../../domain/entities/format/format-phase.entity';
import { FormatPlace } from '../../../domain/entities/format/format-place.entity';
import { FormatLien } from '../../../domain/entities/format/format-lien.entity';

export function makeEquipe(
  overrides: Partial<{
    ref: string;
    nom: string;
    fictive: boolean;
    equipeId: number | null;
  }> = {},
): EquipeSimulation {
  return new EquipeSimulation(
    overrides.ref ?? 'real:1',
    overrides.nom ?? 'Équipe A',
    overrides.fictive ?? false,
    'equipeId' in overrides ? (overrides.equipeId ?? null) : 1,
  );
}

export function makeEquipesReelles(n: number): EquipeSimulation[] {
  return Array.from({ length: n }, (_, i) =>
    makeEquipe({
      ref: `real:${i + 1}`,
      nom: `Équipe ${i + 1}`,
      equipeId: i + 1,
    }),
  );
}

export function makeJour(
  overrides: Partial<{
    id: number;
    editionId: number;
    numeroJour: number;
    date: Date;
    heureDebut: Date;
    heureFin: Date;
    typeJournee: '5V5' | '3V3' | 'MIXTE';
  }> = {},
): InscEditionJour {
  const date = overrides.date ?? new Date('2026-05-23T00:00:00.000Z');
  return new InscEditionJour(
    overrides.id ?? 1,
    overrides.editionId ?? 1,
    overrides.numeroJour ?? 1,
    date,
    overrides.heureDebut ?? new Date('2026-05-23T09:00:00.000Z'),
    overrides.heureFin ?? new Date('2026-05-23T21:30:00.000Z'),
    overrides.typeJournee ?? '5V5',
  );
}

export function makeParametresSportifs(
  overrides: Partial<ParametresSportifs> = {},
): ParametresSportifs {
  return new ParametresSportifs(
    overrides.editionId ?? 1,
    overrides.dureeSurfacageMin ?? 20,
    overrides.dureeMatchPouleMin ?? 27,
    overrides.dureeMatchFinalMin ?? 33,
    overrides.dureeInterMatchMin ?? null,
    overrides.delaiMinActivite ?? null,
    overrides.nbPatinoires ?? null,
    overrides.nbPoules ?? null,
    overrides.nbEquipesParPoule ?? null,
    overrides.nbEquipesQualifieesParPoule ?? null,
    overrides.formatPhaseFinale ?? null,
    overrides.reglesTieBreak ?? null,
    overrides.nbPlacesMax ?? 16,
    overrides.dureesPenaliteSecondes ?? {},
    overrides.surfacageTousLesNMatchs ?? null,
    overrides.surfacageAvantFinale ?? false,
    overrides.delaiClotureClassementMin ?? null,
  );
}

export function makeMatchGenere(
  overrides: Partial<{
    numMatch: number;
    jour: number;
    matchCase: number;
    equipe1Ref: string;
    equipe1Nom: string;
    equipe2Ref: string;
    equipe2Nom: string;
    dateHeure: Date;
    dureeMin: number;
    is3v3: boolean;
    poule: string | null;
    phase: 'BRASSAGE' | 'QUALIFICATION' | 'FINALE';
    refVainqueurProduit: string | null;
    groupeId: number | null;
    refPerdantProduit: string | null;
    patinoire: number | null;
  }> = {},
): MatchGenere {
  return new MatchGenere(
    overrides.numMatch ?? 1,
    overrides.jour ?? 1,
    overrides.matchCase ?? 1,
    overrides.equipe1Ref ?? 'real:1',
    overrides.equipe1Nom ?? 'Équipe 1',
    overrides.equipe2Ref ?? 'real:2',
    overrides.equipe2Nom ?? 'Équipe 2',
    overrides.dateHeure ?? new Date('2026-05-23T09:00:00.000Z'),
    overrides.dureeMin ?? 27,
    overrides.is3v3 ?? false,
    overrides.poule ?? 'A',
    overrides.phase ?? 'BRASSAGE',
    overrides.refVainqueurProduit ?? null,
    overrides.groupeId ?? null,
    overrides.refPerdantProduit ?? null,
    overrides.patinoire ?? null,
  );
}

export function makeActiviteGeneree(
  overrides: Partial<ActiviteGeneree> = {},
): ActiviteGeneree {
  return {
    creneauId: overrides.creneauId ?? 1,
    activiteId: overrides.activiteId ?? 1,
    activiteLabel: overrides.activiteLabel ?? 'Repas',
    equipeRef: overrides.equipeRef ?? 'real:1',
    equipeNom: overrides.equipeNom ?? 'Équipe 1',
    debut: overrides.debut ?? new Date('2026-05-23T11:00:00.000Z'),
    fin: overrides.fin ?? new Date('2026-05-23T11:40:00.000Z'),
  };
}

export function makeActiviteCatalogue(
  overrides: Partial<{
    id: number;
    editionId: number;
    label: string;
    dureeParEquipeMin: number;
    capaciteParallele: number;
    createdAt: Date;
  }> = {},
): ActiviteCatalogue {
  return new ActiviteCatalogue(
    overrides.id ?? 1,
    overrides.editionId ?? 1,
    overrides.label ?? 'Repas',
    overrides.dureeParEquipeMin ?? 40,
    overrides.capaciteParallele ?? 4,
    overrides.createdAt ?? new Date('2026-05-01T00:00:00.000Z'),
  );
}

export function makeCreneauActivite(
  overrides: Partial<{
    id: number;
    editionId: number;
    activiteId: number;
    date: Date;
    heureDebut: Date;
    dureeMin: number;
    equipeId: number | null;
    equipeLabel: string | null;
    statut: CreneauActiviteStatut;
    createdAt: Date;
  }> = {},
): CreneauActivite {
  return new CreneauActivite(
    overrides.id ?? 1,
    overrides.editionId ?? 1,
    overrides.activiteId ?? 1,
    overrides.date ?? new Date('2026-05-23T00:00:00.000Z'),
    overrides.heureDebut ?? new Date('2026-05-23T11:00:00.000Z'),
    overrides.dureeMin ?? 40,
    'equipeId' in overrides ? (overrides.equipeId ?? null) : null,
    'equipeLabel' in overrides ? (overrides.equipeLabel ?? null) : null,
    overrides.statut ?? CreneauActiviteStatut.LIBRE,
    overrides.createdAt ?? new Date('2026-05-01T00:00:00.000Z'),
  );
}

export function makeSimulationResult(
  overrides: Partial<{
    id: string;
    editionId: number;
    generatedAt: Date;
    score: { penalty: number; slack: number };
    violations: string[];
    equipes: EquipeSimulation[];
    matches: MatchGenere[];
    activites: SimulationResult['activites'];
    mode: SimulationResult['mode'];
    surfacages: SimulationResult['surfacages'];
    violationsDetail: SimulationResult['violationsDetail'];
  }> = {},
): SimulationResult {
  return new SimulationResult(
    overrides.id ?? 'sim-1',
    overrides.editionId ?? 1,
    overrides.generatedAt ?? new Date('2026-09-05T10:00:00.000Z'),
    overrides.score ?? { penalty: 0, slack: 0 },
    overrides.violations ?? [],
    overrides.equipes ?? makeEquipesReelles(2),
    overrides.matches ?? [makeMatchGenere()],
    overrides.activites ?? [],
    overrides.mode ?? {
      parametresParDefautUtilises: [],
      effectifComplete: false,
    },
    overrides.surfacages ?? [],
    overrides.violationsDetail ?? [],
  );
}

export const FORMAT_PHASE_FINALE = FormatPhaseFinale;

// ─── Tirage des poules : édition 2027 (spec planning-affectation-equipes-aux-poules §4.1) ──

export type EquipeRef2027 = {
  id: number;
  nom: string;
  groupeRegional: string | null;
  /** null = non inscrite (Rennes, club organisateur, place réservée). */
  statut: string | null;
};

/** Référentiel de l'édition 2027 : 12 équipes, dont 5 franciliennes. */
export const EQUIPES_REF_2027: EquipeRef2027[] = [
  { id: 1, nom: 'Meudon', groupeRegional: 'Île-de-France', statut: 'VALIDEE' },
  {
    id: 2,
    nom: 'Champigny',
    groupeRegional: 'Île-de-France',
    statut: 'DOSSIER_COMPLET',
  },
  {
    id: 3,
    nom: 'Les Volants',
    groupeRegional: 'Île-de-France',
    statut: 'PAIEMENT_ATTENDU',
  },
  { id: 4, nom: 'Rennes', groupeRegional: 'Bretagne', statut: null },
  { id: 5, nom: 'Tours', groupeRegional: null, statut: 'VALIDEE' },
  { id: 6, nom: 'Caen', groupeRegional: null, statut: 'RESERVEE' },
  { id: 7, nom: 'Neuilly', groupeRegional: 'Île-de-France', statut: 'VALIDEE' },
  {
    id: 8,
    nom: 'Dammarie',
    groupeRegional: 'Île-de-France',
    statut: 'CANDIDATE',
  },
  { id: 9, nom: 'La Roche', groupeRegional: null, statut: 'DOSSIER_EN_COURS' },
  { id: 10, nom: 'Brest', groupeRegional: 'Bretagne', statut: 'VALIDEE' },
  { id: 11, nom: 'Le Mans', groupeRegional: null, statut: 'VALIDEE' },
  { id: 12, nom: 'Meyrin', groupeRegional: null, statut: 'VALIDEE' },
];

/** Finalistes de l'édition précédente (têtes de série 1 et 2) utilisés par les tests. */
export const FINALISTES_PRECEDENTS_2027 = [1, 7]; // Meudon, Neuilly

/** Poules attendues du critère 1 (ordre des places = ordre de la liste). */
export const POULE_A_2027 = [
  'Meudon',
  'Champigny',
  'Les Volants',
  'Rennes',
  'Tours',
  'Caen',
];
export const POULE_B_2027 = [
  'Neuilly',
  'Dammarie',
  'La Roche',
  'Brest',
  'Le Mans',
  'Meyrin',
];

export const GROUPE_A_2027 = 10;
export const GROUPE_B_2027 = 20;
/** Places ALIAS : 101-106 (poule A), 201-206 (poule B). */
export const placeId2027 = (groupeId: number, position: number) =>
  groupeId * 10 + position;

/**
 * Formule 2027 simplifiée : phase 1 = 2 poules de 6 (ALIAS), phase 2 = une
 * demi-finale à places LIEE (jamais affectables). `affectations` : placeId →
 * équipe du référentiel (number) ou libellé libre (string).
 */
export function makeGraphe2027(
  affectations: Map<number, number | string> = new Map(),
  nomParRef: Map<number, string> = new Map(
    EQUIPES_REF_2027.map((e) => [e.id, e.nom]),
  ),
): FormatGraphe {
  const place = (groupeId: number, position: number) => {
    const id = placeId2027(groupeId, position);
    const a = affectations.get(id);
    return new FormatPlace(
      id,
      groupeId,
      position,
      'ALIAS',
      `Place ${position}`,
      null,
      typeof a === 'number' ? a : null,
      typeof a === 'string' ? a : null,
      typeof a === 'number' ? (nomParRef.get(a) ?? null) : (a ?? null),
    );
  };
  const groupeA = new FormatGroupe(
    GROUPE_A_2027,
    1,
    'Poule A',
    1,
    [1, 2, 3, 4, 5, 6].map((p) => place(GROUPE_A_2027, p)),
  );
  const groupeB = new FormatGroupe(
    GROUPE_B_2027,
    1,
    'Poule B',
    2,
    [1, 2, 3, 4, 5, 6].map((p) => place(GROUPE_B_2027, p)),
  );
  const demi = new FormatGroupe(30, 2, 'Demi 1', 1, [
    new FormatPlace(301, 30, 1, 'LIEE', null, 900),
    new FormatPlace(302, 30, 2, 'LIEE', null, 901),
  ]);
  return new FormatGraphe(
    2,
    [
      new FormatPhase(1, 2, 'Poules', 1, []),
      new FormatPhase(2, 2, 'Finales', 2, []),
    ],
    [groupeA, groupeB, demi],
    [],
    false,
    null,
  );
}

/** Affectations du critère 1 : POULE_A_2027 en 101-106, POULE_B_2027 en 201-206. */
export function affectationsCritere1(): Map<number, number> {
  const idParNom = new Map(EQUIPES_REF_2027.map((e) => [e.nom, e.id]));
  const m = new Map<number, number>();
  POULE_A_2027.forEach((nom, i) =>
    m.set(placeId2027(GROUPE_A_2027, i + 1), idParNom.get(nom)!),
  );
  POULE_B_2027.forEach((nom, i) =>
    m.set(placeId2027(GROUPE_B_2027, i + 1), idParNom.get(nom)!),
  );
  return m;
}

// ─── Graphe 2027 complet (spec planning-phase-sur-plusieurs-jours, critères 1, 2 et 5) ──
//
// Reproduit le graphe de l'édition 2 en prod (dump-complet-…-2026-11-21T19-27-31-877Z.sql) :
// phases 5 (Brassage), 6 (Demi-finales et classement), 7 (Finales), groupes 12 à 21,
// places 27 à 54 et liens 27 à 54, avec les mêmes ids.

/** Jours 2027 : J1 sam. 29/05 09:00–21:35 (755 min), J2 dim. 30/05 08:00–17:00 (540 min). */
export const JOURS_2027: InscEditionJour[] = [
  new InscEditionJour(
    1,
    2,
    1,
    new Date('2027-05-29T00:00:00.000Z'),
    new Date('2027-05-29T09:00:00.000Z'),
    new Date('2027-05-29T21:35:00.000Z'),
    '5V5',
  ),
  new InscEditionJour(
    2,
    2,
    2,
    new Date('2027-05-30T00:00:00.000Z'),
    new Date('2027-05-30T08:00:00.000Z'),
    new Date('2027-05-30T17:00:00.000Z'),
    '5V5',
  ),
];

/** Places ALIAS de prod : poule A (groupe 12) = 27-32, poule B (groupe 13) = 33-38. */
export const PLACES_ALIAS_2027 = {
  12: [27, 28, 29, 30, 31, 32],
  13: [33, 34, 35, 36, 37, 38],
} as const;

/**
 * Graphe 2027 complet. `joursBrassage` : associations de la phase 5 (par défaut
 * J1 = 4 tours, J2 = 1 tour) ; les phases 6 et 7 sont sur J2 (`joursPhase6`
 * pour les rattacher à d'autres jours).
 */
export function makeGraphe2027Complet(
  joursBrassage: FormatPhaseJourFixture[] = [
    { editionJourId: 1, nbTours: 4 },
    { editionJourId: 2, nbTours: 1 },
  ],
  joursPhase6: FormatPhaseJourFixture[] = [{ editionJourId: 2, nbTours: null }],
): FormatGraphe {
  const alias = (groupeId: 12 | 13) =>
    PLACES_ALIAS_2027[groupeId].map(
      (id, i) =>
        new FormatPlace(id, groupeId, i + 1, 'ALIAS', `Place ${i + 1}`, null),
    );
  // [placeId, groupeId, position, lienEntrantId]
  const liees: [number, number, number, number][] = [
    [39, 14, 1, 27],
    [40, 14, 2, 34],
    [41, 15, 1, 33],
    [42, 15, 2, 28],
    [43, 16, 1, 29],
    [44, 16, 2, 35],
    [45, 17, 1, 30],
    [46, 17, 2, 36],
    [47, 18, 1, 31],
    [48, 18, 2, 37],
    [49, 19, 1, 32],
    [50, 19, 2, 38],
    [51, 21, 1, 39],
    [52, 21, 2, 41],
    [53, 20, 1, 40],
    [54, 20, 2, 42],
  ];
  const placesLiees = (groupeId: number) =>
    liees
      .filter(([, g]) => g === groupeId)
      .map(
        ([id, g, pos, lien]) => new FormatPlace(id, g, pos, 'LIEE', null, lien),
      );
  const groupes = [
    new FormatGroupe(12, 5, 'Poule A', 1, alias(12)),
    new FormatGroupe(13, 5, 'Poule B', 2, alias(13)),
    new FormatGroupe(14, 6, 'Demi-finale 1', 1, placesLiees(14)),
    new FormatGroupe(15, 6, 'Demi-finale 2', 2, placesLiees(15)),
    new FormatGroupe(16, 6, 'Match 5e place', 3, placesLiees(16)),
    new FormatGroupe(17, 6, 'Match 7e place', 4, placesLiees(17)),
    new FormatGroupe(18, 6, 'Match 9e place', 5, placesLiees(18)),
    new FormatGroupe(19, 6, 'Match 11e place', 6, placesLiees(19)),
    new FormatGroupe(20, 7, 'Petite finale', 1, placesLiees(20)),
    new FormatGroupe(21, 7, 'Finale', 2, placesLiees(21)),
  ];
  // [id, groupeSourceId, rangSource, etat, groupeCibleId, placeCibleId]
  const liens: [
    number,
    number,
    number,
    'LIE' | 'ELIMINE',
    number | null,
    number | null,
  ][] = [
    [27, 12, 1, 'LIE', 14, 39],
    [28, 12, 2, 'LIE', 15, 42],
    [29, 12, 3, 'LIE', 16, 43],
    [30, 12, 4, 'LIE', 17, 45],
    [31, 12, 5, 'LIE', 18, 47],
    [32, 12, 6, 'LIE', 19, 49],
    [33, 13, 1, 'LIE', 15, 41],
    [34, 13, 2, 'LIE', 14, 40],
    [35, 13, 3, 'LIE', 16, 44],
    [36, 13, 4, 'LIE', 17, 46],
    [37, 13, 5, 'LIE', 18, 48],
    [38, 13, 6, 'LIE', 19, 50],
    [39, 14, 1, 'LIE', 21, 51],
    [40, 14, 2, 'LIE', 20, 53],
    [41, 15, 1, 'LIE', 21, 52],
    [42, 15, 2, 'LIE', 20, 54],
    ...[16, 17, 18, 19, 20, 21].flatMap(
      (g, i): [number, number, number, 'ELIMINE', null, null][] => [
        [43 + 2 * i, g, 1, 'ELIMINE', null, null],
        [44 + 2 * i, g, 2, 'ELIMINE', null, null],
      ],
    ),
  ];
  const phase = (
    id: number,
    nom: string,
    ordre: number,
    jours: FormatPhaseJourFixture[],
  ) =>
    new FormatPhase(
      id,
      2,
      nom,
      ordre,
      jours.map((j) => j.editionJourId),
      jours,
    );
  return new FormatGraphe(
    2,
    [
      phase(5, 'Brassage', 1, joursBrassage),
      phase(6, 'Demi-finales et classement', 2, joursPhase6),
      phase(7, 'Finales', 3, [{ editionJourId: 2, nbTours: null }]),
    ],
    groupes,
    liens.map((l) => new FormatLien(...l)),
    false,
    null,
  );
}

type FormatPhaseJourFixture = { editionJourId: number; nbTours: number | null };

/** Équipes 2027 (`ref:<id>`) et affectation du critère 1 sur les places de prod. */
export function equipesEtAffectation2027Complet(): {
  equipes: EquipeSimulation[];
  affectationParPlace: Map<number, string>;
} {
  const equipes = EQUIPES_REF_2027.map(
    (e) => new EquipeSimulation(`ref:${e.id}`, e.nom, false, null, e.id),
  );
  const refParNom = new Map(equipes.map((e) => [e.nom, e.ref]));
  const affectationParPlace = new Map<number, string>();
  POULE_A_2027.forEach((nom, i) =>
    affectationParPlace.set(PLACES_ALIAS_2027[12][i], refParNom.get(nom)!),
  );
  POULE_B_2027.forEach((nom, i) =>
    affectationParPlace.set(PLACES_ALIAS_2027[13][i], refParNom.get(nom)!),
  );
  return { equipes, affectationParPlace };
}
