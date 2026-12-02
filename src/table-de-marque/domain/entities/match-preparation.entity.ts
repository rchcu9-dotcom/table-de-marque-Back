/**
 * Préparation d'un match avant son ouverture : appel des deux équipes au
 * vestiaire, vérification des feuilles de match, présence des arbitres.
 * Conseillée, jamais bloquante pour l'ouverture du match.
 */
export class MatchPreparation {
  constructor(
    public readonly numMatch: number,
    public readonly equipe1AppeleeAt: Date | null,
    public readonly equipe2AppeleeAt: Date | null,
    public readonly feuillesVerifiees: boolean,
    public readonly arbitresPresents: boolean,
    public readonly updatedBy: number | null,
    public readonly updatedAt: Date | null,
  ) {}

  /** État d'un match dont aucune ligne de préparation n'existe encore. */
  static vide(numMatch: number): MatchPreparation {
    return new MatchPreparation(numMatch, null, null, false, false, null, null);
  }

  /** Les 4 éléments de la liste sont faits. */
  get complete(): boolean {
    return (
      this.equipe1AppeleeAt !== null &&
      this.equipe2AppeleeAt !== null &&
      this.feuillesVerifiees &&
      this.arbitresPresents
    );
  }
}
