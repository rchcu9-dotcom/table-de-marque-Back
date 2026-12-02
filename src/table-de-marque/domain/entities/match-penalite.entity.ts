export class MatchPenalite {
  constructor(
    public readonly id: number,
    public readonly numMatch: number,
    public readonly equipeId: number,
    public readonly joueurId: number,
    public readonly typePenaliteCode: string,
    /** Durée exacte, en secondes (0,5 à 20 min par pas de 30 s). */
    public readonly dureeSecondes: number,
    public readonly tempsJeuDebut: number,
    public readonly createdAt: Date,
  ) {}
}
