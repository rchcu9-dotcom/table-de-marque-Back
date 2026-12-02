export class FormatPlace {
  constructor(
    public readonly id: number,
    public readonly groupeId: number,
    public readonly position: number,
    public readonly origine: 'ALIAS' | 'LIEE',
    public readonly aliasLabel: string | null,
    public readonly lienEntrantId: number | null,
    /** Équipe du référentiel affectée (Phase 1, ALIAS uniquement). Exclusive de equipeLibelle. */
    public readonly equipeRefId: number | null = null,
    /** Équipe libre, nommée seulement. Exclusive de equipeRefId. */
    public readonly equipeLibelle: string | null = null,
    /** Nom d'affichage résolu (référentiel ou libellé libre), null si place vide. */
    public readonly equipeNom: string | null = null,
  ) {}

  get affectee(): boolean {
    return this.equipeRefId != null || this.equipeLibelle != null;
  }
}
