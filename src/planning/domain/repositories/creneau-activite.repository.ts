import { CreneauActivite } from '../entities/creneau-activite.entity';

export const CRENEAU_ACTIVITE_REPOSITORY = Symbol(
  'CRENEAU_ACTIVITE_REPOSITORY',
);

export type CreneauActiviteData = {
  activiteId: number;
  date: Date;
  heureDebut: Date;
  dureeMin: number;
};

export type CreneauAssignation = {
  creneauId: number;
  equipeId: number | null;
  equipeLabel: string | null;
  /**
   * Heure de début confirmée (spec planning-violations-4, J4) : celle de
   * l'activité simulée, éventuellement ajustée. Identique à l'heure du
   * créneau pour une activité non ajustée ; la date ne change jamais.
   */
  heureDebut: Date;
};

export abstract class CreneauActiviteRepository {
  abstract findByEdition(editionId: number): Promise<CreneauActivite[]>;
  abstract findLibresByEdition(editionId: number): Promise<CreneauActivite[]>;
  abstract findConfirmesByEdition(
    editionId: number,
  ): Promise<CreneauActivite[]>;
  abstract create(
    editionId: number,
    data: CreneauActiviteData,
  ): Promise<CreneauActivite>;
  abstract update(
    id: number,
    editionId: number,
    data: CreneauActiviteData,
  ): Promise<CreneauActivite>;
  abstract delete(id: number, editionId: number): Promise<void>;
  /**
   * Remplace `createConfirmees()` (l'ancien moteur créait les lignes à la
   * confirmation) : les créneaux existent déjà (saisis par l'admin), la
   * confirmation ne fait qu'assigner equipeId/equipeLabel et passer le
   * statut à CONFIRME sur les lignes existantes.
   */
  abstract assignerEquipes(
    editionId: number,
    assignations: CreneauAssignation[],
  ): Promise<CreneauActivite[]>;
  /**
   * Génération d'une grille (architecture G6), en une transaction : supprime
   * d'abord, si `supprimerLibres`, les créneaux LIBRE de l'activité à cette
   * date (jamais les CONFIRME), puis crée les nouveaux créneaux.
   */
  abstract remplacerGrille(
    editionId: number,
    cible: { activiteId: number; date: Date },
    supprimerLibres: boolean,
    creneaux: CreneauActiviteData[],
  ): Promise<{ supprimes: number; crees: CreneauActivite[] }>;
}
