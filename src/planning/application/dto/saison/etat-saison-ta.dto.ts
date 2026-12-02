import { DiagnosticSaisonTa } from '../../../domain/saison/diagnostic-saison';
import { TableDump } from '../../../domain/saison/dump-ta';
import { BasculeSaisonDto } from './bascule-saison.dto';

/** Diagnostic du garde-fou (B1–B3) et état de l'assistant « Préparer la nouvelle saison ». */
export type EtatSaisonTaDto = DiagnosticSaisonTa & {
  etapeEdition: string;
  /** Édition active (getEditionActive), null si aucune. */
  editionActiveId: number | null;
  /** Bascule non terminée (toutes éditions), null sinon. */
  basculeEnCours: BasculeSaisonDto | null;
  /** Une bascule peut être démarrée (ou reprise) pour cette édition (B4). */
  basculePossible: boolean;
  /** Raison du refus de démarrer une bascule, null si possible. */
  basculeImpossibleRaison: string | null;
  /** Comptes actuels des tables (volumes que la purge supprimerait). */
  compteurs: Record<TableDump, number>;
};
