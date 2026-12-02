/**
 * Invalidation des caches de lecture publique (SWR mémoire + instantané
 * ta_cache_snapshots) après une purge ou une synchronisation des TA_*
 * (architecture B10). Port du domaine : le planning ne dépend pas de
 * l'infrastructure de cache.
 */
export abstract class TaCacheInvalidator {
  abstract invaliderTout(): Promise<void>;
}
