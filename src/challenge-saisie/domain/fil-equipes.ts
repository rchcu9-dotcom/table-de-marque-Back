import type { EquipeChallenge } from './repositories/challenge-saisie.repository';

/**
 * Fil des équipes du challenge J1 (spec §1.1). Ordre : créneaux challenge du
 * J1 (une fois par équipe, au premier créneau), sinon repli sur l'ordre des
 * équipes. « En cours » = première équipe non terminée (calculé, jamais stocké).
 */
export type StatutPassageEquipe =
  | 'A_VENIR'
  | 'APPELEE'
  | 'EN_COURS'
  | 'TERMINEE';

export type CarteFil = {
  taEquipeId: number;
  nom: string;
  debut: string | null;
  fin: string | null;
  statut: StatutPassageEquipe;
  appeleeA: string | null;
  termineeA: string | null;
};

export type FilChallenge = {
  source: 'CRENEAUX' | 'ORDRE_EQUIPES';
  precedente: CarteFil | null;
  enCours: CarteFil | null;
  suivantes: CarteFil[];
  toutes: CarteFil[];
};

export type CreneauChallenge = {
  equipeId: number;
  equipeNom: string;
  debut: string;
  fin: string;
};

export type EtatPassage = { appeleeA: Date | null; termineeA: Date | null };

export const NB_SUIVANTES = 2;

export function construireFil(params: {
  creneaux: CreneauChallenge[];
  equipesRepli: EquipeChallenge[];
  passages: Map<number, EtatPassage>;
}): FilChallenge {
  const base: Omit<CarteFil, 'statut' | 'appeleeA' | 'termineeA'>[] = [];
  const vus = new Set<number>();
  const creneaux = [...params.creneaux].sort(
    (a, b) => Date.parse(a.debut) - Date.parse(b.debut),
  );
  for (const c of creneaux) {
    if (vus.has(c.equipeId)) continue;
    vus.add(c.equipeId);
    base.push({
      taEquipeId: c.equipeId,
      nom: c.equipeNom,
      debut: c.debut,
      fin: c.fin,
    });
  }
  const source: FilChallenge['source'] =
    base.length > 0 ? 'CRENEAUX' : 'ORDRE_EQUIPES';
  if (base.length === 0) {
    for (const e of params.equipesRepli) {
      base.push({
        taEquipeId: e.taEquipeId,
        nom: e.nom,
        debut: e.challengeA,
        fin: null,
      });
    }
  }

  const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
  const indexEnCours = base.findIndex(
    (c) => !params.passages.get(c.taEquipeId)?.termineeA,
  );
  const toutes: CarteFil[] = base.map((c, i) => {
    const p = params.passages.get(c.taEquipeId);
    const statut: StatutPassageEquipe = p?.termineeA
      ? 'TERMINEE'
      : i === indexEnCours
        ? 'EN_COURS'
        : p?.appeleeA
          ? 'APPELEE'
          : 'A_VENIR';
    return {
      ...c,
      statut,
      appeleeA: iso(p?.appeleeA),
      termineeA: iso(p?.termineeA),
    };
  });

  const enCours = indexEnCours >= 0 ? toutes[indexEnCours] : null;
  const limite = indexEnCours >= 0 ? indexEnCours : toutes.length;
  const precedente =
    [...toutes.slice(0, limite)]
      .reverse()
      .find((c) => c.statut === 'TERMINEE') ?? null;
  const suivantes =
    indexEnCours >= 0
      ? toutes
          .slice(indexEnCours + 1)
          .filter((c) => c.statut !== 'TERMINEE')
          .slice(0, NB_SUIVANTES)
      : [];
  return { source, precedente, enCours, suivantes, toutes };
}
