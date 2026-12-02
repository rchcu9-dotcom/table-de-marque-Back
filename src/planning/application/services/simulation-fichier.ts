import {
  ActiviteGeneree,
  ScoreSimulation,
  SimulationMode,
  SimulationResult,
} from '../../domain/entities/simulation-result.entity';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import {
  MatchGenere,
  PhaseCompetition,
} from '../../domain/entities/match-genere.entity';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import { MotifSurfacage } from '../../domain/services/ordonnancement-patinoire';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { CreneauActivite } from '../../domain/entities/creneau-activite.entity';
import { dateParis } from './violations-libelles';

/**
 * Fichier JSON d'une simulation (spec planning-import-export-simulation-json,
 * §3) : sans perte, relisible par l'import. Les violations n'en font pas
 * partie, elles sont toujours recalculées.
 */
export const FORMAT_FICHIER_SIMULATION = 'rchc-planning-simulation';
export const VERSION_FICHIER_SIMULATION = 1;

export type FichierSimulation = {
  format: typeof FORMAT_FICHIER_SIMULATION;
  version: typeof VERSION_FICHIER_SIMULATION;
  editionId: number;
  exporteLe: string;
  simulationIdOrigine: string;
  equipes: EquipeSimulation[];
  matches: MatchGenere[];
  activites: ActiviteGeneree[];
  surfacages: SurfacageGenere[];
  score: ScoreSimulation;
  mode: SimulationMode;
};

export function versFichierSimulation(
  simulation: SimulationResult,
  maintenant: Date = new Date(),
): FichierSimulation {
  return {
    format: FORMAT_FICHIER_SIMULATION,
    version: VERSION_FICHIER_SIMULATION,
    editionId: simulation.editionId,
    exporteLe: maintenant.toISOString(),
    simulationIdOrigine: simulation.id,
    equipes: simulation.equipes,
    matches: simulation.matches,
    activites: simulation.activites,
    surfacages: simulation.surfacages ?? [],
    score: simulation.score,
    mode: simulation.mode,
  };
}

/** Données de l'édition contre lesquelles un fichier est contrôlé (I2 à I6). */
export type ReferentielImport = {
  editionId: number;
  /** Équipes que `POST /simuler` retiendrait : seule source d'identité (I3). */
  equipes: EquipeSimulation[];
  jours: InscEditionJour[];
  creneaux: CreneauActivite[];
  /** Libellé par activiteId (catalogue de l'édition). */
  libellesActivites: Map<number, string>;
};

export type ContenuImporte = {
  equipes: EquipeSimulation[];
  matches: MatchGenere[];
  activites: ActiviteGeneree[];
  surfacages: SurfacageGenere[];
  score: ScoreSimulation;
  mode: SimulationMode;
};

export type ResultatLecture =
  | { ok: true; contenu: ContenuImporte }
  | { ok: false; erreurs: string[] };

const PHASES: readonly PhaseCompetition[] = [
  'BRASSAGE',
  'QUALIFICATION',
  'FINALE',
];
const MOTIFS: readonly MotifSurfacage[] = ['BLOC', 'ATTENTE', 'AVANT_FINALE'];
const PREFIXE_PLACEHOLDER = 'placeholder:';
/** Au-delà, on arrête de lister : le fichier est manifestement d'un autre planning. */
const MAX_ERREURS = 30;

type Objet = Record<string, unknown>;

const estObjet = (v: unknown): v is Objet =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const estEntier = (v: unknown): v is number => Number.isInteger(v);
const estEntierPositif = (v: unknown): v is number => estEntier(v) && v > 0;
const estTexte = (v: unknown): v is string => typeof v === 'string';

function lireDate(v: unknown): Date | null {
  if (!estTexte(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Contrôle et reconstruit le contenu d'un fichier de simulation (I1 à I6).
 * Pur : aucune lecture en base, le référentiel est fourni par l'appelant.
 * Toutes les erreurs sont collectées (bornées à MAX_ERREURS).
 */
export function lireFichierSimulation(
  brut: unknown,
  ref: ReferentielImport,
): ResultatLecture {
  const erreurs: string[] = [];
  const err = (m: string) => {
    if (erreurs.length < MAX_ERREURS) erreurs.push(m);
  };

  if (!estObjet(brut)) {
    return {
      ok: false,
      erreurs: ['Le fichier ne contient pas un objet JSON.'],
    };
  }

  // I1, I2 : en-tête. Une erreur ici rend la suite sans objet.
  if (brut.format !== FORMAT_FICHIER_SIMULATION) {
    err(
      `Format non reconnu (attendu « ${FORMAT_FICHIER_SIMULATION} ») : ce fichier n'est pas un export JSON de simulation.`,
    );
  } else if (brut.version !== VERSION_FICHIER_SIMULATION) {
    err(
      `Version de fichier ${String(brut.version)} non prise en charge (attendue : ${VERSION_FICHIER_SIMULATION}).`,
    );
  }
  if (brut.editionId !== ref.editionId) {
    err(
      `Le fichier concerne l'édition ${String(brut.editionId)}, pas l'édition ${ref.editionId}.`,
    );
  }
  for (const cle of ['equipes', 'matches', 'activites'] as const) {
    if (!Array.isArray(brut[cle])) err(`Champ « ${cle} » absent ou invalide.`);
  }
  if (brut.surfacages !== undefined && !Array.isArray(brut.surfacages)) {
    err('Champ « surfacages » invalide.');
  }
  if (erreurs.length) return { ok: false, erreurs };

  // I3 : équipes, identité reprise du serveur.
  const equipesServeur = new Map(ref.equipes.map((e) => [e.ref, e]));
  const refsFichier = new Set<string>();
  for (const [i, e] of (brut.equipes as unknown[]).entries()) {
    if (!estObjet(e) || !estTexte(e.ref)) {
      err(`Équipe n°${i + 1} : référence manquante.`);
      continue;
    }
    if (refsFichier.has(e.ref)) err(`Équipe « ${e.ref} » en double.`);
    refsFichier.add(e.ref);
    if (!equipesServeur.has(e.ref)) {
      err(
        `Équipe « ${estTexte(e.nom) ? e.nom : e.ref} » (${e.ref}) inconnue de l'édition : elle ne serait pas retenue par une simulation.`,
      );
    }
  }
  for (const e of ref.equipes) {
    if (!refsFichier.has(e.ref)) {
      err(`Équipe « ${e.nom} » (${e.ref}) absente du fichier.`);
    }
  }
  const equipes = ref.equipes;
  const nomEquipe = (refEquipe: string, nomFichier: unknown): string =>
    equipesServeur.get(refEquipe)?.nom ??
    (estTexte(nomFichier) ? nomFichier : refEquipe);
  const equipeConnue = (r: unknown): r is string =>
    estTexte(r) && (equipesServeur.has(r) || r.startsWith(PREFIXE_PLACEHOLDER));

  // I4 : matchs.
  const jourParNumero = new Map(ref.jours.map((j) => [j.numeroJour, j]));
  const numeros = new Set<number>();
  const numeroUnique = (n: number, quoi: string) => {
    if (numeros.has(n)) err(`${quoi} : numéro ${n} déjà utilisé.`);
    numeros.add(n);
  };
  const verifierJour = (
    quoi: string,
    jour: unknown,
    debut: Date | null,
  ): InscEditionJour | null => {
    const j = estEntier(jour) ? jourParNumero.get(jour) : undefined;
    if (!j) {
      err(`${quoi} : jour ${String(jour)} inexistant pour cette édition.`);
      return null;
    }
    if (debut && dateParis(debut) !== dateParis(j.heureDebut)) {
      err(
        `${quoi} : le ${dateParis(debut)} ne correspond pas au jour ${j.numeroJour} (${dateParis(j.heureDebut)}).`,
      );
    }
    return j;
  };

  const matches: MatchGenere[] = [];
  for (const [i, m] of (brut.matches as unknown[]).entries()) {
    if (!estObjet(m)) {
      err(`Match n°${i + 1} : entrée invalide.`);
      continue;
    }
    const quoi = `Match ${estEntier(m.numMatch) ? `n°${m.numMatch}` : `en position ${i + 1}`}`;
    const dateHeure = lireDate(m.dateHeure);
    let valide = true;
    if (!estEntierPositif(m.numMatch)) {
      err(`${quoi} : numéro invalide.`);
      valide = false;
    } else numeroUnique(m.numMatch, quoi);
    if (!dateHeure) {
      err(`${quoi} : date/heure invalide.`);
      valide = false;
    }
    if (!verifierJour(quoi, m.jour, dateHeure)) valide = false;
    if (!estEntierPositif(m.dureeMin)) {
      err(`${quoi} : durée invalide.`);
      valide = false;
    }
    if (!PHASES.includes(m.phase as PhaseCompetition)) {
      err(`${quoi} : phase « ${String(m.phase)} » inconnue.`);
      valide = false;
    }
    for (const cote of ['equipe1Ref', 'equipe2Ref'] as const) {
      if (!equipeConnue(m[cote])) {
        err(`${quoi} : équipe « ${String(m[cote])} » inconnue.`);
        valide = false;
      }
    }
    if (m.equipe1Ref === m.equipe2Ref) {
      err(`${quoi} : une équipe ne peut pas jouer contre elle-même.`);
      valide = false;
    }
    if (m.patinoire != null && !estEntierPositif(m.patinoire)) {
      err(`${quoi} : patinoire invalide.`);
      valide = false;
    }
    if (!valide) continue;
    const e1 = m.equipe1Ref as string;
    const e2 = m.equipe2Ref as string;
    matches.push(
      new MatchGenere(
        m.numMatch as number,
        m.jour as number,
        estEntier(m.matchCase) ? m.matchCase : i + 1,
        e1,
        nomEquipe(e1, m.equipe1Nom),
        e2,
        nomEquipe(e2, m.equipe2Nom),
        dateHeure!,
        m.dureeMin as number,
        m.is3v3 === true,
        estTexte(m.poule) ? m.poule : null,
        m.phase as PhaseCompetition,
        estTexte(m.refVainqueurProduit) ? m.refVainqueurProduit : null,
        estEntier(m.groupeId) ? m.groupeId : null,
        estTexte(m.refPerdantProduit) ? m.refPerdantProduit : null,
        estEntierPositif(m.patinoire) ? m.patinoire : null,
      ),
    );
  }

  // I6 : surfaçages.
  const surfacages: SurfacageGenere[] = [];
  for (const [i, s] of (
    (brut.surfacages as unknown[] | undefined) ?? []
  ).entries()) {
    const quoi = `Surfaçage n°${i + 1}`;
    if (!estObjet(s)) {
      err(`${quoi} : entrée invalide.`);
      continue;
    }
    const debut = lireDate(s.debut);
    let valide = true;
    if (!estEntierPositif(s.numMatch)) {
      err(`${quoi} : numéro invalide.`);
      valide = false;
    } else numeroUnique(s.numMatch, quoi);
    if (!debut) {
      err(`${quoi} : début invalide.`);
      valide = false;
    }
    if (!verifierJour(quoi, s.jour, debut)) valide = false;
    if (!estEntierPositif(s.patinoire)) {
      err(`${quoi} : patinoire invalide.`);
      valide = false;
    }
    if (!estEntierPositif(s.dureeMin)) {
      err(`${quoi} : durée invalide.`);
      valide = false;
    }
    if (!MOTIFS.includes(s.motif as MotifSurfacage)) {
      err(`${quoi} : motif « ${String(s.motif)} » inconnu.`);
      valide = false;
    }
    if (!valide) continue;
    surfacages.push(
      new SurfacageGenere(
        s.numMatch as number,
        s.jour as number,
        s.patinoire as number,
        debut!,
        s.dureeMin as number,
        s.motif as MotifSurfacage,
      ),
    );
  }

  // I5 : activités.
  const creneauParId = new Map(ref.creneaux.map((c) => [c.id, c]));
  const activites: ActiviteGeneree[] = [];
  for (const [i, a] of (brut.activites as unknown[]).entries()) {
    const quoi = `Activité n°${i + 1}`;
    if (!estObjet(a)) {
      err(`${quoi} : entrée invalide.`);
      continue;
    }
    const creneau = estEntier(a.creneauId)
      ? creneauParId.get(a.creneauId)
      : undefined;
    const debut = lireDate(a.debut);
    const fin = lireDate(a.fin);
    let valide = true;
    if (!creneau) {
      err(`${quoi} : créneau ${String(a.creneauId)} inconnu ou déjà confirmé.`);
      valide = false;
    } else if (a.activiteId !== creneau.activiteId) {
      err(
        `${quoi} : le créneau ${creneau.id} est un « ${ref.libellesActivites.get(creneau.activiteId) ?? creneau.activiteId} », pas l'activité ${String(a.activiteId)}.`,
      );
      valide = false;
    }
    if (!debut || !fin || fin <= debut) {
      err(`${quoi} : début/fin invalides.`);
      valide = false;
    } else if (creneau && dateParis(debut) !== dateParis(creneau.heureDebut)) {
      err(
        `${quoi} : le ${dateParis(debut)} ne correspond pas à la date du créneau ${creneau.id} (${dateParis(creneau.heureDebut)}).`,
      );
      valide = false;
    }
    if (!equipeConnue(a.equipeRef)) {
      err(`${quoi} : équipe « ${String(a.equipeRef)} » inconnue.`);
      valide = false;
    }
    if (!valide) continue;
    const equipeRef = a.equipeRef as string;
    activites.push({
      creneauId: creneau!.id,
      activiteId: creneau!.activiteId,
      activiteLabel:
        ref.libellesActivites.get(creneau!.activiteId) ??
        (estTexte(a.activiteLabel)
          ? a.activiteLabel
          : String(creneau!.activiteId)),
      equipeRef,
      equipeNom: nomEquipe(equipeRef, a.equipeNom),
      debut: debut!,
      fin: fin!,
    });
  }

  if (erreurs.length) return { ok: false, erreurs };

  return {
    ok: true,
    contenu: {
      equipes,
      matches,
      activites,
      surfacages,
      score: lireScore(brut.score),
      mode: lireMode(brut.mode, equipes),
    },
  };
}

function lireScore(v: unknown): ScoreSimulation {
  if (
    estObjet(v) &&
    typeof v.penalty === 'number' &&
    typeof v.slack === 'number'
  )
    return { penalty: v.penalty, slack: v.slack };
  return { penalty: 0, slack: 0 };
}

/** Mode informatif : repris du fichier, sauf ce que le serveur sait mieux. */
function lireMode(v: unknown, equipes: EquipeSimulation[]): SimulationMode {
  const params =
    estObjet(v) && Array.isArray(v.parametresParDefautUtilises)
      ? v.parametresParDefautUtilises.filter(estTexte)
      : [];
  return {
    parametresParDefautUtilises: params,
    effectifComplete: equipes.some((e) => e.fictive),
    nbNonSynchronisees: equipes.filter((e) => !e.fictive && e.equipeId == null)
      .length,
  };
}
