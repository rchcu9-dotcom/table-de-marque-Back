import { MatchLiveEtat } from '../enums/match-live-etat.enum';

/** Validation courante d'un résultat (spec tdm-validation-resultat-et-impact §2.1). */
export type ValidationResultat = {
  initiales: string;
  valideAt: Date;
  /** Vainqueur aux tirs au but (match à élimination terminé à égalité), sinon null. */
  vainqueurTabEquipeId: number | null;
};

export class MatchLive {
  constructor(
    public readonly numMatch: number,
    public readonly etat: MatchLiveEtat,
    public readonly tempsEcouleSecondes: number,
    public readonly chronoEnCours: boolean,
    public readonly chronoDerniereMajAt: Date | null,
    public readonly score1Cache: number,
    public readonly score2Cache: number,
    public readonly createdAt: Date,
    public readonly updatedAt: Date,
    /**
     * Lue seulement : `MatchLiveRepository.upsert` ne l'écrit jamais. Seule la transaction
     * de validation / réouverture (module validation) la renseigne ou l'efface.
     */
    public readonly validation: ValidationResultat | null = null,
  ) {}
}
