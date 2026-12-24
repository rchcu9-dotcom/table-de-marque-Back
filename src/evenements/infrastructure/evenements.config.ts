export type ConfigWebhook = { url: string; jeton: string; secret: string };

export type ConfigEvenements = {
  /** null : l'API répond 401 à tous. */
  jetonApi: string | null;
  /** null : aucun envoi. */
  webhook: ConfigWebhook | null;
  /** Problèmes de configuration, sans aucune valeur (journalisés au démarrage). */
  avertissements: string[];
};

const HOTES_LOCAUX = ['localhost', '127.0.0.1'];

function lire(env: NodeJS.ProcessEnv, nom: string): string | null {
  return (env[nom] ?? '').trim() || null;
}

function urlRefusee(brut: string, production: boolean): string | null {
  let url: URL;
  try {
    url = new URL(brut);
  } catch {
    return 'EVENEMENTS_WEBHOOK_URL invalide';
  }
  if (url.username || url.password) {
    return 'EVENEMENTS_WEBHOOK_URL ne doit pas contenir d’identifiants';
  }
  if (url.protocol === 'https:') return null;
  if (
    url.protocol === 'http:' &&
    !production &&
    HOTES_LOCAUX.includes(url.hostname)
  ) {
    return null;
  }
  return 'EVENEMENTS_WEBHOOK_URL doit être en https';
}

/** Lue à l'appel, et non au chargement du module, comme la configuration du throttler. */
export function lireConfigEvenements(
  env: NodeJS.ProcessEnv = process.env,
): ConfigEvenements {
  const jetonApi = lire(env, 'EVENEMENTS_API_TOKEN');
  const url = lire(env, 'EVENEMENTS_WEBHOOK_URL');
  const jeton = lire(env, 'EVENEMENTS_WEBHOOK_TOKEN');
  const secret = lire(env, 'EVENEMENTS_WEBHOOK_SECRET');
  if (!url && !jeton && !secret) {
    return { jetonApi, webhook: null, avertissements: [] };
  }

  const avertissements: string[] = [];
  if (!url) avertissements.push('EVENEMENTS_WEBHOOK_URL absente');
  if (!jeton) avertissements.push('EVENEMENTS_WEBHOOK_TOKEN absent');
  if (!secret) avertissements.push('EVENEMENTS_WEBHOOK_SECRET absent');
  if (url) {
    const refus = urlRefusee(url, env.NODE_ENV === 'production');
    if (refus) avertissements.push(refus);
  }
  const webhook =
    url && jeton && secret && avertissements.length === 0
      ? { url, jeton, secret }
      : null;
  return { jetonApi, webhook, avertissements };
}
