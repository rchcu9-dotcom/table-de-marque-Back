export enum MatchLiveEtat {
  PLANIFIE = 'PLANIFIE',
  ANNONCE = 'ANNONCE',
  EN_COURS = 'EN_COURS',
  EN_PAUSE = 'EN_PAUSE',
  TERMINE = 'TERMINE',
  /** Résultat validé (initiales de l'arbitre, tirs au but) : seul état « acquis ». */
  VALIDE = 'VALIDE',
}
