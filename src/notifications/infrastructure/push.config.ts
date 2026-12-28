import { createECDH } from 'crypto';

export type ClesVapid = {
  subject: string;
  publicKey: string;
  privateKey: string;
};

export type ConfigPush = {
  /** null : notifications inactives. */
  vapid: ClesVapid | null;
  /** Problèmes de configuration, sans aucune valeur (journalisés au démarrage). */
  avertissements: string[];
};

const BASE64URL = /^[A-Za-z0-9_-]+$/;

function octets(cle: string): Buffer | null {
  return BASE64URL.test(cle) ? Buffer.from(cle, 'base64url') : null;
}

function contactValide(subject: string): boolean {
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(subject)) return true;
  try {
    return new URL(subject).protocol === 'https:';
  } catch {
    return false;
  }
}

/** La clé publique est-elle bien celle de la clé privée ? Une paire mélangée échouerait à chaque envoi. */
function paireCoherente(publique: Buffer, privee: Buffer): boolean {
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(privee);
    return ecdh.getPublicKey().equals(publique);
  } catch {
    return false;
  }
}

/** Lue à l'appel, et non au chargement du module, comme lireConfigEvenements. */
export function lireConfigPush(
  env: NodeJS.ProcessEnv = process.env,
): ConfigPush {
  const lire = (nom: string) => (env[nom] ?? '').trim();
  const publicKey = lire('VAPID_PUBLIC_KEY');
  const privateKey = lire('VAPID_PRIVATE_KEY');
  const subject = lire('VAPID_SUBJECT');
  if (!publicKey && !privateKey && !subject) {
    return { vapid: null, avertissements: [] };
  }

  const avertissements: string[] = [];
  const publique = octets(publicKey);
  const privee = octets(privateKey);
  if (publique?.length !== 65) {
    avertissements.push('VAPID_PUBLIC_KEY absente ou invalide');
  }
  if (privee?.length !== 32) {
    avertissements.push('VAPID_PRIVATE_KEY absente ou invalide');
  }
  if (!contactValide(subject)) {
    avertissements.push('VAPID_SUBJECT absent ou invalide (mailto: ou https:)');
  }
  if (
    avertissements.length === 0 &&
    !paireCoherente(publique as Buffer, privee as Buffer)
  ) {
    avertissements.push(
      'VAPID_PUBLIC_KEY et VAPID_PRIVATE_KEY ne forment pas une paire',
    );
  }
  return {
    vapid:
      avertissements.length === 0 ? { subject, publicKey, privateKey } : null,
    avertissements,
  };
}

const LIMITE_DEFAUT = 60;

/** Requêtes par minute, par route et par IP. Le public de la patinoire peut partager une même IP. */
export function limiteRequetes(env: NodeJS.ProcessEnv = process.env): number {
  const brut = (env.NOTIFICATIONS_THROTTLE_LIMIT ?? '').trim();
  const valeur = /^\d+$/.test(brut) ? Number(brut) : 0;
  return Number.isSafeInteger(valeur) && valeur > 0 ? valeur : LIMITE_DEFAUT;
}
