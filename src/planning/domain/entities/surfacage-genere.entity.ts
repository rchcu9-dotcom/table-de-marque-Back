import type { MotifSurfacage } from '../services/ordonnancement-patinoire';

/**
 * Surfaçage produit par la simulation (spec planning-ordonnancement-patinoire-
 * et-surfacage, architecture O10). Liste dédiée de SimulationResult, jamais
 * mêlée aux matchs. À la confirmation, il devient une ligne SURFACAGE de
 * TA_MATCHS (convention 2026, O11) : son numéro est pris dans la séquence 5v5.
 */
export class SurfacageGenere {
  constructor(
    public readonly numMatch: number,
    public readonly jour: number,
    /** Patinoire (1…n) : simulation uniquement, non persistée (TA_MATCHS n'a pas de colonne). */
    public readonly patinoire: number,
    public readonly debut: Date,
    public readonly dureeMin: number,
    public readonly motif: MotifSurfacage,
  ) {}
}
