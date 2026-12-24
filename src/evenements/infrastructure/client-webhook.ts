import { Injectable } from '@nestjs/common';
import type { ConfigWebhook } from './evenements.config';
import { signer } from './signature';

export const DELAI_REPONSE_MS = 5_000;

export type ResultatEnvoi = {
  ok: boolean;
  /** Pour les logs : code HTTP ou nom d'erreur, jamais l'URL ni un secret. */
  detail: string;
};

@Injectable()
export class ClientWebhook {
  /** Un POST signé. Succès : 2xx en moins de 5 s. Une redirection est un échec. Ne lève jamais. */
  async envoyer(
    config: ConfigWebhook,
    evenementId: number,
    corps: string,
  ): Promise<ResultatEnvoi> {
    const horodatage = Math.floor(Date.now() / 1000);
    try {
      const reponse = await fetch(config.url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(DELAI_REPONSE_MS),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.jeton}`,
          'X-RCHC-Evenement-Id': String(evenementId),
          'X-RCHC-Horodatage': String(horodatage),
          'X-RCHC-Signature': signer(config.secret, horodatage, corps),
        },
        body: corps,
      });
      // Corps de réponse inutile : abandonné pour libérer la connexion.
      await reponse.body?.cancel().catch(() => undefined);
      return { ok: reponse.ok, detail: `HTTP ${reponse.status}` };
    } catch (err) {
      return { ok: false, detail: nomErreur(err) };
    }
  }
}

/** Le message de l'erreur peut contenir l'adresse du destinataire : on n'en garde que le code. */
function nomErreur(err: unknown): string {
  if (!(err instanceof Error)) return 'erreur inconnue';
  const code = (err.cause as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : err.name;
}
