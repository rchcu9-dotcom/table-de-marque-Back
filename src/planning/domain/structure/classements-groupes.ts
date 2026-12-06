import type { ClassementPouleEngine } from '@/domain/equipe/services/classement-poule.engine';
import type { NatureGroupe } from './nature-groupes';

/**
 * Classements des groupes de poule du graphe (spec tournoi-5v5-selon-formule-
 * sportive §3.4, Arch A4 / §2.3). Fonction pure : le moteur est passé en entrée.
 */

export type LigneClassementGroupe = {
  rang: number;
  /** ta_equipes.ID, null pour une place encore en attente. */
  equipeId: number | null;
  nom: string;
  logoUrl: string | null;
  joues: number;
  victoires: number;
  nuls: number;
  defaites: number;
  points: number;
  bp: number;
  bc: number;
  diff: number;
  /** Place non résolue (libellé d'attente « 1er Groupe Poule A »). */
  enAttente: boolean;
};

export type ClassementGroupe = {
  groupeId: number;
  /** Tous les matchs du groupe ont un résultat retenu. */
  complet: boolean;
  equipes: LigneClassementGroupe[];
};

export type MatchGroupeClassement = {
  numMatch: number;
  groupeId: number;
  equipeId1: number | null;
  equipeId2: number | null;
  libelle1: string;
  libelle2: string;
  score: { scoreA: number; scoreB: number } | null;
};

export type EntreeClassementsGroupes = {
  groupes: { id: number; nature: NatureGroupe | null }[];
  matchs: MatchGroupeClassement[];
  nomParEquipeId: Map<number, string>;
  logoParNom: (nom: string) => string | null;
  reglesTieBreak: string[] | null;
};

const NATURES_CLASSEES: ReadonlySet<NatureGroupe> = new Set<NatureGroupe>([
  'POULE',
  'POULE_CLASSEMENT',
]);

function cleAttente(libelle: string): string {
  return libelle.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function construireClassementsGroupes(
  e: EntreeClassementsGroupes,
  engine: Pick<ClassementPouleEngine, 'compute'>,
): ClassementGroupe[] {
  const out: ClassementGroupe[] = [];
  for (const groupe of e.groupes) {
    if (!groupe.nature || !NATURES_CLASSEES.has(groupe.nature)) continue;
    const matchs = e.matchs.filter((m) => m.groupeId === groupe.id);
    if (matchs.length === 0) continue;

    const equipeIds: number[] = [];
    const nomParId = new Map<number, string>();
    const attentes = new Map<string, string>();
    const noter = (id: number | null, libelle: string) => {
      if (id == null) {
        const cle = cleAttente(libelle);
        if (cle && !attentes.has(cle)) attentes.set(cle, libelle.trim());
        return;
      }
      if (!equipeIds.includes(id)) equipeIds.push(id);
      if (!nomParId.has(id)) {
        nomParId.set(id, e.nomParEquipeId.get(id)?.trim() || libelle.trim());
      }
    };
    for (const m of matchs) {
      noter(m.equipeId1, m.libelle1);
      noter(m.equipeId2, m.libelle2);
    }

    const resultats = matchs
      .filter((m) => m.score && m.equipeId1 != null && m.equipeId2 != null)
      .map((m) => ({
        equipeIdA: m.equipeId1!,
        equipeIdB: m.equipeId2!,
        scoreA: m.score!.scoreA,
        scoreB: m.score!.scoreB,
      }));

    const stats = [
      ...engine.compute(equipeIds, resultats, e.reglesTieBreak),
    ].sort((a, b) => a.rang - b.rang);
    const lignes: LigneClassementGroupe[] = stats.map((s) => {
      const nom = nomParId.get(s.equipeId) ?? String(s.equipeId);
      return {
        rang: s.rang,
        equipeId: s.equipeId,
        nom,
        logoUrl: e.logoParNom(nom),
        joues: s.joues,
        victoires: s.victoires,
        nuls: s.nuls,
        defaites: s.defaites,
        points: s.points,
        bp: s.bp,
        bc: s.bc,
        diff: s.diff,
        enAttente: false,
      };
    });
    let rang = lignes.length;
    for (const libelle of attentes.values()) {
      rang += 1;
      lignes.push({
        rang,
        equipeId: null,
        nom: libelle,
        logoUrl: null,
        joues: 0,
        victoires: 0,
        nuls: 0,
        defaites: 0,
        points: 0,
        bp: 0,
        bc: 0,
        diff: 0,
        enAttente: true,
      });
    }

    out.push({
      groupeId: groupe.id,
      complet: matchs.every((m) => m.score != null),
      equipes: lignes,
    });
  }
  return out;
}
