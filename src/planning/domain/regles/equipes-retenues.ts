import { InscriptionStatut } from '@/inscription/domain/enums/inscription-statut.enum';
import { FormatGraphe } from '../entities/format/format-graphe.entity';
import { FormatGroupe } from '../entities/format/format-groupe.entity';
import { FormatPlace } from '../entities/format/format-place.entity';

/**
 * Statuts d'inscription NON retenus pour la simulation du planning (spec §2.5).
 * Règle 2027 de Lionel : « tout sauf la liste d'attente » ; REFUSEE exclue par
 * construction. Le statut ANNULEE cité par la spec n'existe pas dans
 * InscriptionStatut. Paramétrable par code (decisions.json, agent arch).
 */
export const STATUTS_EXCLUS_SIMULATION: readonly InscriptionStatut[] = [
  InscriptionStatut.LISTE_ATTENTE,
  InscriptionStatut.REFUSEE,
];

export function estRetenuePourSimulation(statut: string): boolean {
  return !(STATUTS_EXCLUS_SIMULATION as readonly string[]).includes(statut);
}

/** Phase d'ordre minimal du graphe (la « Phase 1 »), ou null si graphe vide. */
export function phase1Id(graphe: FormatGraphe): number | null {
  if (graphe.phases.length === 0) return null;
  return [...graphe.phases].sort((a, b) => a.ordre - b.ordre)[0].id;
}

/** Groupes de la Phase 1, triés par ordre. */
export function groupesPhase1(graphe: FormatGraphe): FormatGroupe[] {
  const id = phase1Id(graphe);
  if (id == null) return [];
  return graphe.groupes
    .filter((g) => g.phaseId === id)
    .sort((a, b) => a.ordre - b.ordre);
}

/**
 * Places pouvant recevoir une équipe : origine ALIAS, groupe de la Phase 1.
 * Ordre stable : groupe (ordre) puis position.
 */
export function placesAffectablesPhase1(graphe: FormatGraphe): FormatPlace[] {
  return groupesPhase1(graphe).flatMap((g) =>
    [...g.places]
      .filter((p) => p.origine === 'ALIAS')
      .sort((a, b) => a.position - b.position),
  );
}
