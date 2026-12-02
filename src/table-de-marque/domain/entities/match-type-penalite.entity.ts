export class MatchTypePenalite {
  constructor(
    public readonly code: string,
    public readonly libelle: string,
    /** Durée par défaut, en secondes : celle de l'édition si réglée, sinon celle du type. */
    public readonly dureeSecondesDefaut: number,
    public readonly actif: boolean,
  ) {}
}
