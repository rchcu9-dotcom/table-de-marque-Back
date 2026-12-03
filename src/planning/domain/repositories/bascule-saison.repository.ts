import { BasculeSaison, StatutBascule } from '../saison/bascule-saison.entity';
import { TableDump } from '../saison/dump-ta';

export type ChampsBascule = Partial<{
  utilisateurId: number | null;
  auteurEmail: string | null;
  volumesPurges: Record<string, number>;
  nbSlotsResolus: number;
  nbMatchsCrees: number;
  confirmationId: number | null;
}>;

export type DumpAStocker = {
  contenu: Buffer;
  sha256: string;
  taille: number;
  compteurs: Record<TableDump, number>;
  nomFichier: string;
};

/** Journal et état des bascules de saison (architecture B5, B12). */
export abstract class BasculeSaisonRepository {
  /** Bascule non terminée et non abandonnée (au plus une), toutes éditions. */
  abstract enCours(): Promise<BasculeSaison | null>;
  abstract derniereTerminee(): Promise<BasculeSaison | null>;
  abstract trouver(id: number): Promise<BasculeSaison | null>;
  abstract creerAvecDump(input: {
    editionId: number;
    editionSortanteId: number | null;
    utilisateurId: number | null;
    auteurEmail: string | null;
    dump: DumpAStocker;
  }): Promise<BasculeSaison>;
  /** Refait le dump d'une bascule encore en DUMP_OK (dump périmé). */
  abstract remplacerDump(
    basculeId: number,
    dump: DumpAStocker,
    auteur: { utilisateurId: number | null; auteurEmail: string | null },
  ): Promise<BasculeSaison>;
  abstract lireDump(basculeId: number): Promise<{
    contenu: Buffer;
    sha256: string;
    taille: number;
    nomFichier: string;
  } | null>;
  /**
   * Passe la bascule à `vers` si son statut actuel est dans `depuis` (sinon
   * null : changement concurrent). Renseigne la date de l'étape.
   */
  abstract avancer(
    id: number,
    depuis: StatutBascule[],
    vers: StatutBascule,
    champs?: ChampsBascule,
  ): Promise<BasculeSaison | null>;
  abstract majChamps(id: number, champs: ChampsBascule): Promise<void>;
  abstract journal(editionId: number): Promise<BasculeSaison[]>;
}
