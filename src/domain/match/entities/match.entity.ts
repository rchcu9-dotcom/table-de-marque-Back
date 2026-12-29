export class Match {
  constructor(
    public id: string,
    public date: Date,
    public teamA: string,
    public teamB: string,
    public status: 'planned' | 'ongoing' | 'finished' | 'deleted' = 'planned',
    public scoreA: number | null = null,
    public scoreB: number | null = null,
    public teamALogo?: string | null,
    public teamBLogo?: string | null,
    public pouleCode?: string | null,
    public pouleName?: string | null,
    public competitionType: '5v5' | '3v3' | 'challenge' = '5v5',
    public surface: 'GG' | 'PG' = 'GG',
    public phase: 'brassage' | 'qualification' | 'finales' | null = null,
    public jour: 'J1' | 'J2' | 'J3' | null = null,
    public ecart: number | null = null,
    /**
     * Rattachement au groupe du format de compétition (ADR-008, spec
     * tournoi-5v5-selon-formule-sportive A6) ; null sans rattachement (legacy).
     */
    public groupeId: number | null = null,
    public groupeNom: string | null = null,
    public phaseId: number | null = null,
    public phaseNom: string | null = null,
    /** Côté vainqueur aux tirs au but, enregistré à la validation ; null sinon. */
    public vainqueurTab: 'A' | 'B' | null = null,
  ) {}
}
