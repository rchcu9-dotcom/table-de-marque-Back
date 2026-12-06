export type CacheKey =
  | 'equipes'
  | 'classement'
  | 'matches'
  | 'j3carres'
  | 'meals'
  | 'planning'
  | 'presentation'
  | 'bootstrap'
  // Structure publique du tournoi et créneaux d'activité publics (spec planning challenges/repas, D9).
  | 'structure'
  | 'creneaux-activite';

export type CacheEntry<T> = { data: T; updatedAt: number };
