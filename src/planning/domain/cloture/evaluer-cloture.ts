import { ORDRE_BASCULE, StatutBascule } from '../saison/bascule-saison.entity';

/**
 * Check-list « Inscriptions clôturées » (docs/specs/cloture-2-checklist-
 * publication-planning.md §3-4, architecture C2-C3). Pure : toutes les
 * entrées sont lues par EtatClotureService ; la même évaluation sert la route
 * GET …/cloture et la publication.
 */
export const CLES_CLOTURE = [
  'EQUIPES_INSCRITES',
  'FORMULE_POULES',
  'SAISON_ARCHIVEE',
  'EQUIPES_JOUEURS_SITE',
  'PLANNING_CONFIRME',
  'PLANNING_PUBLIE',
] as const;
export type CleLigneCloture = (typeof CLES_CLOTURE)[number];

/** Lignes 2 à 5 : prérequis de la publication. */
export const CLES_PREREQUIS_PUBLICATION: readonly CleLigneCloture[] = [
  'FORMULE_POULES',
  'SAISON_ARCHIVEE',
  'EQUIPES_JOUEURS_SITE',
  'PLANNING_CONFIRME',
];

export const LIBELLES_CLOTURE: Record<CleLigneCloture, string> = {
  EQUIPES_INSCRITES: 'Équipes inscrites',
  FORMULE_POULES: 'Formule sportive et poules',
  SAISON_ARCHIVEE: 'Saison précédente archivée',
  EQUIPES_JOUEURS_SITE: 'Équipes et joueurs du site',
  PLANNING_CONFIRME: 'Planning confirmé',
  PLANNING_PUBLIE: 'Publier le planning',
};

export type DetailsLigne = Record<string, number | string | boolean | null>;

export type LigneCloture = {
  cle: CleLigneCloture;
  fait: boolean;
  /** Ligne 1 : dossiers incomplets ou paiements en attente ; ligne 5 : forçage. */
  avertissement: boolean;
  details: DetailsLigne;
  /** Ligne 6 seulement : pourquoi « Publier » est grisé. */
  motifBlocage: string | null;
};

export type EntreeCloture = {
  etape: string;
  affichagePlanningPublic: boolean;
  candidatures: {
    retenues: number;
    nbPlacesMax: number;
    dossiersComplets: number;
    paiementsAttendus: number;
  };
  parametresSportifsRemplis: boolean;
  affectationPhase1: { avecGraphe: boolean; places: number; fictives: number };
  bascule: { statut: StatutBascule | null; synchroAt: Date | null };
  site: { nbEquipes: number; nbJoueurs: number };
  confirmation: {
    confirmedAt: Date;
    nbMatchsCrees: number;
    forcageEquipesFictives: boolean;
  } | null;
  /** Premier et dernier jour de l'édition (YYYY-MM-DD). */
  plage: { du: string; au: string } | null;
};

export type EtatCloture = {
  lignes: LigneCloture[];
  publiable: boolean;
  manquantes: CleLigneCloture[];
};

/** Statuts d'inscription comptés comme « retenus » (miroir de front/src/utils/etatDesLieux.ts). */
export const STATUTS_RETENUS: readonly string[] = [
  'VALIDEE',
  'DOSSIER_EN_COURS',
  'DOSSIER_COMPLET',
];

export function compterCandidatures(
  statuts: string[],
  nbPlacesMax: number,
): EntreeCloture['candidatures'] {
  return {
    retenues: statuts.filter((s) => STATUTS_RETENUS.includes(s)).length,
    nbPlacesMax,
    dossiersComplets: statuts.filter((s) => s === 'DOSSIER_COMPLET').length,
    paiementsAttendus: statuts.filter((s) => s === 'PAIEMENT_ATTENDU').length,
  };
}

/** Miroir back de parametresSportifsRemplis (front/src/utils/etatDesLieux.ts). */
export function parametresSportifsRemplis(p: {
  nbPatinoires: number | null;
  nbPoules: number | null;
  nbEquipesParPoule: number | null;
}): boolean {
  return (
    p.nbPatinoires != null && p.nbPoules != null && p.nbEquipesParPoule != null
  );
}

/** Rang de bascule le plus avancé parmi les bascules non abandonnées de l'édition. */
export function statutBasculeEdition(
  bascules: { statut: StatutBascule }[],
): StatutBascule | null {
  let meilleur = -1;
  for (const b of bascules) {
    const rang = ORDRE_BASCULE.indexOf(b.statut);
    if (rang > meilleur) meilleur = rang;
  }
  return meilleur < 0 ? null : ORDRE_BASCULE[meilleur];
}

function atteint(statut: StatutBascule | null, seuil: StatutBascule): boolean {
  if (statut == null) return false;
  const rang = ORDRE_BASCULE.indexOf(statut);
  return rang >= 0 && rang >= ORDRE_BASCULE.indexOf(seuil);
}

const iso = (d: Date | null | undefined): string | null =>
  d ? d.toISOString() : null;

export function evaluerCloture(e: EntreeCloture): EtatCloture {
  const c = e.candidatures;
  const ligne1: LigneCloture = {
    cle: 'EQUIPES_INSCRITES',
    fait: true,
    avertissement: c.dossiersComplets < c.retenues || c.paiementsAttendus > 0,
    details: { ...c },
    motifBlocage: null,
  };

  const a = e.affectationPhase1;
  const affectationOk = a.fictives === 0 && (!a.avecGraphe || a.places > 0);
  const ligne2: LigneCloture = {
    cle: 'FORMULE_POULES',
    fait: e.parametresSportifsRemplis && affectationOk,
    avertissement: false,
    details: {
      parametresSportifsRemplis: e.parametresSportifsRemplis,
      avecGraphe: a.avecGraphe,
      places: a.places,
      affectees: Math.max(0, a.places - a.fictives),
      fictives: a.fictives,
    },
    motifBlocage: null,
  };

  const ligne3: LigneCloture = {
    cle: 'SAISON_ARCHIVEE',
    fait: atteint(e.bascule.statut, 'PURGEE'),
    avertissement: false,
    details: { statutBascule: e.bascule.statut },
    motifBlocage: null,
  };

  const ligne4: LigneCloture = {
    cle: 'EQUIPES_JOUEURS_SITE',
    fait: atteint(e.bascule.statut, 'EQUIPES_SYNCHRONISEES'),
    avertissement: false,
    details: {
      nbEquipes: e.site.nbEquipes,
      nbJoueurs: e.site.nbJoueurs,
      synchroLe: iso(e.bascule.synchroAt),
    },
    motifBlocage: null,
  };

  const conf = e.confirmation;
  const ligne5: LigneCloture = {
    cle: 'PLANNING_CONFIRME',
    fait: e.bascule.statut === 'TERMINEE',
    avertissement: conf?.forcageEquipesFictives === true,
    details: {
      nbMatchs: conf?.nbMatchsCrees ?? null,
      confirmeLe: iso(conf?.confirmedAt),
      forcageEquipesFictives: conf?.forcageEquipesFictives ?? false,
      du: e.plage?.du ?? null,
      au: e.plage?.au ?? null,
    },
    motifBlocage: null,
  };

  const prerequis = [ligne2, ligne3, ligne4, ligne5];
  const manquantes = prerequis.filter((l) => !l.fait).map((l) => l.cle);
  const cloturee = e.etape === 'CLOTUREE';
  const publiable = cloturee && manquantes.length === 0;

  const ligne6: LigneCloture = {
    cle: 'PLANNING_PUBLIE',
    fait: e.affichagePlanningPublic,
    avertissement: false,
    details: {},
    motifBlocage:
      e.affichagePlanningPublic || publiable
        ? null
        : !cloturee
          ? 'Les inscriptions ne sont pas clôturées.'
          : `À faire d'abord : ${manquantes.map((k) => LIBELLES_CLOTURE[k]).join(', ')}.`,
  };

  return {
    lignes: [ligne1, ligne2, ligne3, ligne4, ligne5, ligne6],
    publiable,
    manquantes,
  };
}
