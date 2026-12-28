import { AtelierType } from './atelier.entity';

export type TentativeMetrics =
  | { type: 'vitesse'; tempsMs: number; tempsTotal?: number }
  | { type: 'tir'; tirs: number[]; totalPoints: number }
  | {
      type: 'glisse_crosse';
      tempsMs: number;
      /** Portes manquées. */
      penalites: number;
      /**
       * Pénalité par porte de l'édition (ms), présente seulement si elle diffère
       * du défaut de 5 s (PENALITE_PORTE_DEFAUT_MS) : les lecteurs appliquent
       * `penaliteMs ?? 5000`.
       */
      penaliteMs?: number;
    }
  | {
      type: 'gardien_arret';
      tempsMs: number;
      nbButs: number;
      tempsTotal: number;
    };

/** Pénalité par porte manquée quand l'édition n'en fixe pas (spec challenge J1 joueurs). */
export const PENALITE_PORTE_DEFAUT_MS = 5000;

export class TentativeAtelier {
  constructor(
    public id: string,
    public atelierId: string,
    public joueurId: string,
    public type: AtelierType,
    public metrics: TentativeMetrics,
    public createdAt: Date,
  ) {}
}
