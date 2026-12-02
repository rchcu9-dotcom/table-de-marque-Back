/**
 * Répartition des tours d'une phase de poule entre ses jours (spec
 * planning-phase-sur-plusieurs-jours, P3 à P5). Module pur : la capacité de
 * chaque jour est fournie en minutes, aucune horloge, aucun fuseau.
 */

export type JourDePhase = {
  jourId: number;
  numeroJour: number;
  /** null = pas de saisie (répartition automatique si aucun jour de la phase n'a de saisie). */
  nbTours: number | null;
  /** Amplitude brute du jour en minutes (heureFin − heureDebut). */
  capaciteMin: number;
  /**
   * Durée estimée (minutes) de la journée si elle reçoit `nb` tours de la
   * phase à partir de l'index global `debut`, matchs des autres phases du
   * jour, surfaçages et délais compris. Fournie pour tous les jours : la
   * répartition automatique remplit chaque jour selon cette durée (P4 bis).
   */
  dureeEstimeeMin?: (debut: number, nb: number) => number;
};

/** Intervalle de tours [debut, fin[ (index globaux de tour, à partir de 0). */
export type IntervalleTours = { debut: number; fin: number };

export type ModeRepartition = 'EXPLICITE' | 'AUTOMATIQUE';

export type RepartitionTours = {
  mode: ModeRepartition;
  /** Clé : jourId. Chaque jour de la phase a une entrée, éventuellement vide (debut = fin). */
  parJour: Map<number, IntervalleTours>;
};

const parOrdreDesJours = (a: JourDePhase, b: JourDePhase) =>
  a.numeroJour - b.numeroJour || a.jourId - b.jourId;

/** Saisie explicite : au moins un jour de la phase a un nombre de tours renseigné. */
export function estSaisieExplicite(jours: JourDePhase[]): boolean {
  return jours.some((j) => j.nbTours != null);
}

/**
 * P3 (explicite) : intervalles contigus dans l'ordre des jours, un jour sans
 * saisie prend 0 tour. Une somme incohérente est bloquée en amont par la
 * validation (P5) ; ici, la répartition reste totale : les intervalles sont
 * tronqués à `totalTours`.
 *
 * P4 bis (automatique, durée estimée fournie pour chaque jour) : remplissage
 * dans l'ordre des jours. Chaque jour, sauf le dernier, reçoit autant de tours
 * entiers que sa durée estimée tient dans son amplitude ; le dernier jour
 * reçoit le reste, même s'il déborde (le débordement est signalé par la
 * vérification du planning).
 *
 * P4 (automatique, sans estimation) : au prorata de la capacité, méthode du
 * plus fort reste (égalité : jour le plus long, puis premier jour), tours
 * entiers et dans l'ordre.
 */
export function repartirTours(
  totalTours: number,
  jours: JourDePhase[],
): RepartitionTours {
  const ordonnes = [...jours].sort(parOrdreDesJours);
  const parJour = new Map<number, IntervalleTours>();
  const total = Math.max(0, Math.floor(totalTours));

  if (estSaisieExplicite(ordonnes)) {
    let curseur = 0;
    for (const j of ordonnes) {
      const nb = Math.max(0, Math.floor(j.nbTours ?? 0));
      const debut = Math.min(curseur, total);
      const fin = Math.min(curseur + nb, total);
      parJour.set(j.jourId, { debut, fin });
      curseur += nb;
    }
    return { mode: 'EXPLICITE', parJour };
  }

  const quotas =
    ordonnes.length > 0 && ordonnes.every((j) => j.dureeEstimeeMin)
      ? repartitionParRemplissage(total, ordonnes)
      : repartitionPlusFortReste(total, ordonnes);
  let curseur = 0;
  ordonnes.forEach((j, i) => {
    parJour.set(j.jourId, { debut: curseur, fin: curseur + quotas[i] });
    curseur += quotas[i];
  });
  return { mode: 'AUTOMATIQUE', parJour };
}

/** P4 bis : nombre de tours de chaque jour (même ordre que `jours`, déjà triés). */
function repartitionParRemplissage(
  total: number,
  jours: JourDePhase[],
): number[] {
  const parts = jours.map(() => 0);
  let curseur = 0;
  jours.forEach((j, i) => {
    const restant = total - curseur;
    if (i === jours.length - 1) {
      parts[i] = restant;
      return;
    }
    let nb = 0;
    while (nb < restant && j.dureeEstimeeMin!(curseur, nb + 1) <= j.capaciteMin)
      nb++;
    parts[i] = nb;
    curseur += nb;
  });
  return parts;
}

/** Nombre de tours de chaque jour (même ordre que `jours`, déjà triés). */
function repartitionPlusFortReste(
  total: number,
  jours: JourDePhase[],
): number[] {
  if (jours.length === 0 || total === 0) return jours.map(() => 0);
  const capacites = jours.map((j) => Math.max(0, j.capaciteMin));
  const somme = capacites.reduce((s, c) => s + c, 0);
  // Capacités toutes nulles (jours mal renseignés) : parts égales.
  const poids = somme > 0 ? capacites : jours.map(() => 1);
  const sommePoids = somme > 0 ? somme : jours.length;

  const exacts = poids.map((p) => (total * p) / sommePoids);
  const parts = exacts.map((x) => Math.floor(x));
  let reste = total - parts.reduce((s, x) => s + x, 0);

  const ordreReste = jours
    .map((_, i) => i)
    .sort(
      (a, b) =>
        exacts[b] - parts[b] - (exacts[a] - parts[a]) ||
        poids[b] - poids[a] ||
        a - b,
    );
  for (const i of ordreReste) {
    if (reste <= 0) break;
    parts[i] += 1;
    reste -= 1;
  }
  return parts;
}

/**
 * Estimation (P4 bis) de la durée d'une journée sur ses patinoires, avec les
 * mêmes règles que l'ordonnancement : matchs répartis sur les patinoires,
 * inter-match entre deux matchs, un surfaçage tous les N matchs (le compteur
 * repart chaque jour), plus le délai de clôture et le surfaçage d'avant
 * finale quand ils s'appliquent ce jour-là. Estimation et non placement
 * exact : la vérification du planning reste juge des débordements.
 */
export function dureeJourneeEstimeeMin(input: {
  dureesMatchsMin: number[];
  nbPatinoires: number;
  dureeSurfacageMin: number;
  surfacageTousLesNMatchs: number;
  dureeInterMatchMin: number;
  delaiClotureMin: number;
  surfacageAvantFinale: boolean;
}): number {
  const nbMatchs = input.dureesMatchsMin.length;
  if (nbMatchs === 0) return 0;
  const nbPatinoires = Math.max(1, Math.floor(input.nbPatinoires || 1));
  const n = Math.max(1, Math.floor(input.surfacageTousLesNMatchs || 1));
  const parPatinoire = Math.ceil(nbMatchs / nbPatinoires);
  const jeu = input.dureesMatchsMin.reduce((s, d) => s + d, 0) / nbPatinoires;
  const interMatch =
    (parPatinoire - 1) * Math.max(0, input.dureeInterMatchMin || 0);
  const surfacages =
    (Math.floor((parPatinoire - 1) / n) +
      (input.surfacageAvantFinale ? 1 : 0)) *
    Math.max(0, input.dureeSurfacageMin || 0);
  return (
    jeu + interMatch + surfacages + Math.max(0, input.delaiClotureMin || 0)
  );
}

/** P5 : une saisie explicite doit couvrir exactement le nombre de tours de la phase. */
export function verifierToursSaisis(
  totalTours: number,
  jours: JourDePhase[],
): { ok: true } | { ok: false; totalSaisi: number } {
  if (!estSaisieExplicite(jours)) return { ok: true };
  const totalSaisi = jours.reduce((s, j) => s + (j.nbTours ?? 0), 0);
  return totalSaisi === totalTours ? { ok: true } : { ok: false, totalSaisi };
}
