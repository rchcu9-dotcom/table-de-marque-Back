/**
 * Plan de synchronisation des ta_equipes (architecture B8), pur.
 *
 * Source : les équipes affectées aux places ALIAS de la phase 1 (feature 3).
 * - équipe du référentiel : ligne liée par EQUIPE_REF_ID, sinon ligne non liée
 *   de même nom (normalisé), reliée ; sinon création (ID = max + 1) ;
 * - équipe libre : ligne de même nom, sinon création sans EQUIPE_REF_ID.
 * Les lignes ni retenues ni référencées par TA_MATCHS sont supprimées (elles
 * sont dans le dump de la bascule).
 */
export type EquipeAPlacer = {
  /** `ref:<equipeRefId>` ou `libre:<placeId>` (refs de simulation, feature 3). */
  cle: string;
  equipeRefId: number | null;
  nom: string;
};

export type LigneTaEquipe = {
  id: number;
  equipe: string;
  equipeRefId: number | null;
};

export type PlanSynchro = {
  creer: {
    id: number;
    equipe: string;
    image: string;
    equipeRefId: number | null;
    cle: string;
  }[];
  mettreAJour: {
    id: number;
    equipe: string;
    equipeRefId: number | null;
    cle: string;
    /** true si la ligne a été reliée par son nom (EQUIPE_REF_ID jusque-là NULL). */
    lieeParNom: boolean;
  }[];
  supprimer: number[];
  /** clé d'équipe → ta_equipes.ID (résolution des slots, B9). */
  taIdParCle: Map<string, number>;
};

export const EQUIPE_NOM_MAX = 50;

/** Comparaison des noms : casse, accents et espaces ignorés. */
export function cleNom(nom: string): string {
  return nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function planifierSynchro(
  equipes: EquipeAPlacer[],
  existantes: LigneTaEquipe[],
  idsReferencesParTaMatchs: Set<number>,
  slugifier: (nom: string) => string,
): PlanSynchro {
  const plan: PlanSynchro = {
    creer: [],
    mettreAJour: [],
    supprimer: [],
    taIdParCle: new Map(),
  };
  const utilisees = new Set<number>();
  let prochainId = existantes.reduce((max, l) => Math.max(max, l.id), 0) + 1;

  const parRef = new Map<number, LigneTaEquipe>();
  for (const l of [...existantes].sort((a, b) => b.id - a.id)) {
    // Doublon de liaison : la ligne la plus récente gagne (même règle que la simulation).
    if (l.equipeRefId != null && !parRef.has(l.equipeRefId))
      parRef.set(l.equipeRefId, l);
  }
  const libreParNom = (nom: string, refOuNull: number | null) =>
    existantes.find(
      (l) =>
        !utilisees.has(l.id) &&
        cleNom(l.equipe) === cleNom(nom) &&
        // Une ligne liée à une autre équipe du référentiel n'est jamais reprise par nom.
        (l.equipeRefId == null || l.equipeRefId === refOuNull),
    );

  // Les équipes du référentiel d'abord : elles ont priorité sur un nom libre identique.
  const ordonnees = [...equipes].sort(
    (a, b) => Number(b.equipeRefId != null) - Number(a.equipeRefId != null),
  );
  for (const e of ordonnees) {
    const nom = e.nom.trim().slice(0, EQUIPE_NOM_MAX);
    let ligne = e.equipeRefId != null ? parRef.get(e.equipeRefId) : undefined;
    if (ligne && utilisees.has(ligne.id)) ligne = undefined;
    const lieeParNom = !ligne;
    if (!ligne) ligne = libreParNom(e.nom, e.equipeRefId);

    if (ligne) {
      utilisees.add(ligne.id);
      plan.mettreAJour.push({
        id: ligne.id,
        equipe: nom,
        equipeRefId: e.equipeRefId ?? ligne.equipeRefId,
        cle: e.cle,
        lieeParNom:
          lieeParNom && e.equipeRefId != null && ligne.equipeRefId == null,
      });
      plan.taIdParCle.set(e.cle, ligne.id);
    } else {
      const id = prochainId++;
      plan.creer.push({
        id,
        equipe: nom,
        image: slugifier(nom),
        equipeRefId: e.equipeRefId,
        cle: e.cle,
      });
      plan.taIdParCle.set(e.cle, id);
    }
  }

  for (const l of existantes) {
    if (!utilisees.has(l.id) && !idsReferencesParTaMatchs.has(l.id))
      plan.supprimer.push(l.id);
  }
  plan.supprimer.sort((a, b) => a - b);
  return plan;
}
