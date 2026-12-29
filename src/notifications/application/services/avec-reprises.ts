import type { Logger } from '@nestjs/common';
import { decrireErreur } from './decrire-erreur';
import { pause } from './pause';

/** Une coupure passagère de la base ne doit pas priver toute une équipe de notification. */
const REPRISES_MS = [1_000, 5_000];

/** Ne lève jamais : après le dernier essai, l'erreur va au journal, précédée de `echec`. */
export async function avecReprises(
  logger: Logger,
  echec: string,
  action: () => Promise<void>,
): Promise<void> {
  for (let essai = 0; ; essai++) {
    try {
      return await action();
    } catch (err) {
      if (essai === REPRISES_MS.length) {
        logger.error(`${echec} : ${decrireErreur(err)}`);
        return;
      }
      await pause(REPRISES_MS[essai]);
    }
  }
}
