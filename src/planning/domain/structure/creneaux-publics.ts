import { dateCalendaire, isoParis } from './heure-paris';
import {
  CreneauActivitePublic,
  JourStructure,
  jourDeDate,
} from './structure-commun';
import { creneauxLegacy, LegacyEntree } from './legacy-structure-2026';

/**
 * Créneaux d'activité publics (spec §2.2 ; Arch D3/D5). Pur.
 */

export type CreneauBrut = {
  id: number;
  activiteId: number;
  /** Colonne @db.Date (minuit UTC). */
  date: Date;
  heureDebut: Date;
  dureeMin: number;
  equipeId: number | null;
  equipeLabel: string | null;
};

export type EntreeCreneaux = {
  publie: boolean;
  jours: JourStructure[];
  creneaux: CreneauBrut[];
  /** id d'activité → libellé du catalogue. */
  activites: Map<number, string>;
  /** ta_equipes.ID → nom. */
  nomParEquipeId: Map<number, string>;
  /** D5 : libellé placeholder → équipe résolue (slots de matchs résolus). */
  resolutionParLibelle: Map<string, { equipeId: number; nom: string }>;
  legacy: LegacyEntree | null;
  /**
   * Spec planning-repas-j2-conflits-phases-finales (R2), facultatif : plages
   * des matchs dont au moins une équipe n'est pas encore déterminée.
   */
  matchsEnAttente?: { debut: Date; fin: Date }[];
};

export type DonneesCreneaux = Omit<EntreeCreneaux, 'publie' | 'jours'>;

/**
 * Clé de comparaison des libellés placeholder (espaces et casse neutralisés). Le mot
 * « Groupe » est ignoré : « 1er Groupe Poule A » (libellés écrits avant la spec
 * ux-libelles-placeholders-groupes-statuts) et « 1er Poule A » ont la même clé.
 */
export function cleLibelle(libelle: string): string {
  return libelle
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\bgroupe /g, '');
}

function equipeDuCreneau(
  c: CreneauBrut,
  e: EntreeCreneaux,
): { equipeId: number | null; equipeNom: string } | null {
  if (c.equipeId != null) {
    return {
      equipeId: c.equipeId,
      equipeNom:
        e.nomParEquipeId.get(c.equipeId) ??
        c.equipeLabel ??
        `Équipe ${c.equipeId}`,
    };
  }
  const libelle = c.equipeLabel?.trim();
  if (!libelle) return null;
  const resolu = e.resolutionParLibelle.get(cleLibelle(libelle));
  if (resolu) return { equipeId: resolu.equipeId, equipeNom: resolu.nom };
  return { equipeId: null, equipeNom: libelle };
}

function trier(a: CreneauActivitePublic, b: CreneauActivitePublic): number {
  const ta = Date.parse(a.debut);
  const tb = Date.parse(b.debut);
  if (ta !== tb) return ta - tb;
  return a.id - b.id;
}

export function construireCreneauxPublics(
  e: EntreeCreneaux,
): CreneauActivitePublic[] {
  if (!e.publie) return [];
  if (e.legacy) return creneauxLegacy(e.legacy, e.jours).sort(trier);
  const out: CreneauActivitePublic[] = [];
  for (const c of e.creneaux) {
    const equipe = equipeDuCreneau(c, e);
    if (!equipe) continue; // créneau libre : jamais public
    const label = e.activites.get(c.activiteId);
    if (label == null) continue;
    const jour = jourDeDate(e.jours, dateCalendaire(c.date));
    if (!jour) continue;
    const debutMs = c.heureDebut.getTime();
    const finMs = debutMs + c.dureeMin * 60_000;
    // R2 : seule une équipe connue peut être prise par un match à placeholder ;
    // un créneau lui-même rattaché à une place suit déjà cette place.
    const horaireIncertain =
      equipe.equipeId != null &&
      (e.matchsEnAttente ?? []).some(
        (m) => debutMs < m.fin.getTime() && finMs > m.debut.getTime(),
      );
    out.push({
      id: c.id,
      activiteId: c.activiteId,
      activiteLabel: label,
      jour,
      debut: isoParis(c.heureDebut),
      fin: isoParis(new Date(finMs)),
      ...equipe,
      ...(horaireIncertain ? { horaireIncertain: true } : {}),
    });
  }
  return out.sort(trier);
}
