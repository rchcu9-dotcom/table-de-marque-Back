import { createHash } from 'crypto';

const HOTES_EXACTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
];
const SUFFIXES = ['.push.apple.com', '.notify.windows.com'];

/** ASCII imprimable sans antislash : `URL` et `url.parse` (web-push) liraient l'hôte différemment. */
const ENDPOINT_SUR = /^https:\/\/[\x21-\x5b\x5d-\x7e]+$/i;

/**
 * Adresse push normalisée, ou null si elle est refusée. L'adresse vient d'un visiteur
 * anonyme et le back va l'appeler : seuls les services push connus sont admis.
 */
export function normaliserEndpoint(brut: string): string | null {
  const url = lireUrl(brut);
  if (!url || !ENDPOINT_SUR.test(brut)) return null;
  if (url.protocol !== 'https:' || url.port || url.username || url.password) {
    return null;
  }
  const hote = url.hostname;
  if (
    !HOTES_EXACTS.includes(hote) &&
    !SUFFIXES.some((s) => hote.endsWith(s) && hote.length > s.length)
  ) {
    return null;
  }
  url.hash = '';
  return url.href;
}

/** Hôte seul, borné : le reste de l'adresse identifie un appareil et ne va jamais dans un log. */
export function hotePourJournal(brut: string): string {
  return lireUrl(brut)?.hostname.slice(0, 100) || 'adresse illisible';
}

export function empreinteEndpoint(endpointNormalise: string): string {
  return createHash('sha256').update(endpointNormalise).digest('hex');
}

function lireUrl(brut: string): URL | null {
  try {
    return new URL(brut);
  } catch {
    return null;
  }
}
