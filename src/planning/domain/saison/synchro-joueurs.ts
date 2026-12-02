import { cleNom } from './synchro-equipes';

/**
 * Plan de synchronisation des ta_joueurs depuis les dossiers d'inscription
 * (spec cloture-1, architecture J2 à J7), pur.
 *
 * - seules les équipes `ref:` du plan d'équipes sont synchronisées (J2) ;
 * - rapprochement dans une équipe par nom et prénom normalisés (J3) ;
 * - mise à jour de l'identité seulement, jamais des performances (J4) ;
 * - création à `max(ID) + 1` avec les performances vides legacy (J5) ;
 * - ligne sans correspondance : supprimée sans performance, conservée sinon (J6).
 */
export type PosteTa = 'G' | 'D' | 'A';

/** Correspondance poste du dossier → POSITION legacy (J7). */
export function posteTaDepuisDossier(poste: string): {
  position: PosteTa;
  inconnu: boolean;
} {
  const p = (poste ?? '').trim().toUpperCase();
  switch (p) {
    case 'G':
      return { position: 'G', inconnu: false };
    case 'D':
    case 'DEF':
      return { position: 'D', inconnu: false };
    case 'ATT':
      return { position: 'A', inconnu: false };
    default: {
      const initiale = p.charAt(0);
      if (initiale === 'G' || initiale === 'D' || initiale === 'A') {
        return { position: initiale, inconnu: true };
      }
      return { position: 'A', inconnu: true };
    }
  }
}

export type JoueurDossierSource = {
  /** `ref:<equipeRefId>` (J2). */
  cleEquipe: string;
  dossierJoueurId: number;
  nom: string;
  prenom: string;
  numero: number;
  poste: string;
};

export type LigneTaJoueur = {
  id: number;
  equipeId: number;
  numero: number;
  position: string;
  nom: string;
  prenom: string;
  aPerformances: boolean;
};

export type PerformancesTaJoueur = {
  timeSlalom: number;
  nbPortes: number;
  timeVitesse: number;
  timeTotal: number | null;
  tir1: number | null;
  tir2: number | null;
  tir3: number | null;
  gardienNbBut: number | null;
  gardienTimeAtelier: number;
  gardienTimeVitesse: number;
  gardienTimeTotal: number;
  qf: string | null;
  df: string | null;
  f: string | null;
  v: string | null;
  gardienDf: string | null;
  gardienF: string | null;
  gardienV: string | null;
};

/** Une ligne a des performances dès qu'un temps, un tir ou un résultat est saisi (J6). */
export function aPerformances(row: PerformancesTaJoueur): boolean {
  const entiers = [
    row.timeSlalom,
    row.nbPortes,
    row.timeVitesse,
    row.timeTotal,
    row.tir1,
    row.tir2,
    row.tir3,
    row.gardienNbBut,
    row.gardienTimeAtelier,
    row.gardienTimeVitesse,
    row.gardienTimeTotal,
  ];
  if (entiers.some((n) => n != null && n > 0)) return true;
  const textes = [
    row.qf,
    row.df,
    row.f,
    row.v,
    row.gardienDf,
    row.gardienF,
    row.gardienV,
  ];
  return textes.some((t) => t != null && t.trim() !== '' && t.trim() !== '0');
}

/** Performances d'une ligne créée : convention legacy observée en base (J5). */
export const TA_JOUEUR_PERFS_VIDES = {
  tempsSlalom: '0',
  timeSlalom: 0,
  nbPortes: 0,
  tempsVitesse: '0',
  timeVitesse: 0,
  tempsTotal: '0',
  gardienTempsAtelier: '0',
  gardienTimeAtelier: 0,
  gardienTempsVitesse: '0',
  gardienTimeVitesse: 0,
  gardienTempsTotal: '0',
  gardienTimeTotal: 0,
} as const;

export type PlanSynchroJoueurs = {
  creer: {
    id: number;
    equipeId: number;
    numero: number;
    position: PosteTa;
    nom: string;
    prenom: string;
  }[];
  mettreAJour: {
    id: number;
    numero: number;
    position: PosteTa;
    nom: string;
    prenom: string;
  }[];
  supprimer: number[];
  /** Lignes sans correspondance gardées parce qu'elles ont des performances. */
  conserver: number[];
  postesInconnus: number;
  /** Lignes ta_joueurs des équipes synchronisées après application du plan. */
  total: number;
};

export function planVide(): PlanSynchroJoueurs {
  return {
    creer: [],
    mettreAJour: [],
    supprimer: [],
    conserver: [],
    postesInconnus: 0,
    total: 0,
  };
}

export function planifierSynchroJoueurs(input: {
  joueurs: JoueurDossierSource[];
  existantes: LigneTaJoueur[];
  taIdParCle: Map<string, number>;
  clesSynchronisees: string[];
  equipesSupprimees: number[];
}): PlanSynchroJoueurs {
  const plan = planVide();
  let prochainId =
    input.existantes.reduce((max, l) => Math.max(max, l.id), 0) + 1;

  const lignesParEquipe = new Map<number, LigneTaJoueur[]>();
  for (const l of [...input.existantes].sort((a, b) => a.id - b.id)) {
    const liste = lignesParEquipe.get(l.equipeId) ?? [];
    liste.push(l);
    lignesParEquipe.set(l.equipeId, liste);
  }

  const joueursParCle = new Map<string, JoueurDossierSource[]>();
  for (const j of input.joueurs) {
    const liste = joueursParCle.get(j.cleEquipe) ?? [];
    liste.push(j);
    joueursParCle.set(j.cleEquipe, liste);
  }

  const traitees = new Set<number>();
  const sansCorrespondance = (
    lignes: LigneTaJoueur[],
    utilisees: Set<number>,
  ) => {
    for (const l of lignes) {
      if (utilisees.has(l.id)) continue;
      if (l.aPerformances) plan.conserver.push(l.id);
      else plan.supprimer.push(l.id);
    }
  };

  for (const cle of input.clesSynchronisees) {
    const equipeId = input.taIdParCle.get(cle);
    if (equipeId == null || traitees.has(equipeId)) continue;
    traitees.add(equipeId);

    const lignes = lignesParEquipe.get(equipeId) ?? [];
    const utilisees = new Set<number>();
    const joueurs = [...(joueursParCle.get(cle) ?? [])].sort(
      (a, b) => a.numero - b.numero || a.dossierJoueurId - b.dossierJoueurId,
    );

    for (const j of joueurs) {
      const { position, inconnu } = posteTaDepuisDossier(j.poste);
      if (inconnu) plan.postesInconnus++;
      const nom = j.nom.trim();
      const prenom = j.prenom.trim();
      const ligne = lignes.find(
        (l) =>
          !utilisees.has(l.id) &&
          cleNom(l.nom) === cleNom(nom) &&
          cleNom(l.prenom) === cleNom(prenom),
      );
      if (ligne) {
        utilisees.add(ligne.id);
        const identique =
          ligne.numero === j.numero &&
          ligne.position === position &&
          ligne.nom === nom &&
          ligne.prenom === prenom;
        if (!identique) {
          plan.mettreAJour.push({
            id: ligne.id,
            numero: j.numero,
            position,
            nom,
            prenom,
          });
        }
      } else {
        plan.creer.push({
          id: prochainId++,
          equipeId,
          numero: j.numero,
          position,
          nom,
          prenom,
        });
      }
      plan.total++;
    }

    sansCorrespondance(lignes, utilisees);
    plan.total += lignes.filter(
      (l) => !utilisees.has(l.id) && l.aPerformances,
    ).length;
  }

  // Lignes des équipes supprimées par la synchronisation des équipes (J6).
  for (const equipeId of input.equipesSupprimees) {
    if (traitees.has(equipeId)) continue;
    traitees.add(equipeId);
    sansCorrespondance(lignesParEquipe.get(equipeId) ?? [], new Set());
  }

  plan.supprimer.sort((a, b) => a - b);
  plan.conserver.sort((a, b) => a - b);
  return plan;
}
