import { Injectable } from '@nestjs/common';
import { Agent } from 'https';
import webpush from 'web-push';
import type { ReponsePush } from '../domain/resultat-push';
import type { AbonnementPush, Voie } from '../domain/types';
import type { ClesVapid } from './push.config';

/** Inactivité réseau : seule durée que mesure l'option `timeout` de web-push. */
const INACTIVITE_MS = 5_000;
/** Durée totale d'un envoi. Doit rester inférieure à la réservation (30 s). */
export const DELAI_TOTAL_MS = 10_000;
/** Par voie et par service push. */
const CONNEXIONS_MAX = 50;

const creerAgent = () =>
  new Agent({ keepAlive: true, maxSockets: CONNEXIONS_MAX });

/**
 * Seul fichier qui connaît web-push. Version figée en 3.6.7 : la 4.x est en ESM seul (ADR-010).
 * L'erreur de web-push contient l'adresse de l'appareil : seul son code sort d'ici.
 */
@Injectable()
export class ClientPush {
  /** Un par voie : les annonces ne prennent pas les connexions des appels. */
  private readonly agents: Record<Voie, Agent> = {
    APPELS: creerAgent(),
    ANNONCES: creerAgent(),
  };

  /** Ne lève jamais. */
  async envoyer(
    vapid: ClesVapid,
    abonnement: AbonnementPush,
    corps: string,
    ttlSecondes: number,
    voie: Voie = 'APPELS',
  ): Promise<ReponsePush> {
    let minuterie: NodeJS.Timeout | undefined;
    const delai = new Promise<ReponsePush>((resolve) => {
      minuterie = setTimeout(
        () => resolve({ erreur: 'DELAI_DEPASSE' }),
        DELAI_TOTAL_MS,
      );
    });
    const envoi = webpush
      .sendNotification(
        {
          endpoint: abonnement.endpoint,
          keys: { p256dh: abonnement.p256dh, auth: abonnement.auth },
        },
        corps,
        {
          vapidDetails: vapid,
          TTL: ttlSecondes,
          urgency: 'high',
          timeout: INACTIVITE_MS,
          agent: this.agents[voie],
        },
      )
      .then(
        (r): ReponsePush => ({ statut: r.statusCode }),
        (err: unknown): ReponsePush => lireErreur(err),
      );
    try {
      return await Promise.race([envoi, delai]);
    } finally {
      clearTimeout(minuterie);
    }
  }
}

function lireErreur(err: unknown): ReponsePush {
  const e = (err ?? {}) as {
    statusCode?: unknown;
    headers?: Record<string, unknown>;
    code?: unknown;
    name?: unknown;
    message?: unknown;
  };
  if (typeof e.statusCode === 'number') {
    const retryAfter = e.headers?.['retry-after'];
    return {
      statut: e.statusCode,
      retryAfter: typeof retryAfter === 'string' ? retryAfter : undefined,
    };
  }
  if (typeof e.code === 'string') return { erreur: e.code };
  // web-push ne donne pas de code à son propre délai d'inactivité.
  if (e.message === 'Socket timeout') return { erreur: 'DELAI_DEPASSE' };
  return { erreur: typeof e.name === 'string' ? e.name : 'INCONNUE' };
}
