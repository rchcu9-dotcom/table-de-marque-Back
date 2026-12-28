import type { Appel } from './types';

/**
 * Port utilisé par la table de marque et le challenge pour signaler un NOUVEL appel, une
 * fois celui-ci enregistré. Retour immédiat, ne lève jamais : une notification ne doit ni
 * retarder ni faire échouer un appel (ADR-010).
 */
export abstract class NotifierAppel {
  abstract signaler(appel: Appel): void;
}
