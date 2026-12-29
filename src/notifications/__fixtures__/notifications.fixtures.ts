import webpush from 'web-push';
import type { EnvoiReserve } from '../infrastructure/prisma-envois.repository';
import type { EditionNotifications } from '../infrastructure/prisma-etat-notifications.reader';

/** Vraie paire de clés, générée à chaque exécution : rien de secret dans le dépôt. */
export const CLES = webpush.generateVAPIDKeys();

const VARIABLES = [
  'VAPID_PUBLIC_KEY',
  'VAPID_PRIVATE_KEY',
  'VAPID_SUBJECT',
  'NOTIFICATIONS_THROTTLE_LIMIT',
  'API_READ_ONLY',
] as const;

/** Repart d'un environnement vide, puis pose les variables données. */
export function poserEnv(
  valeurs: Partial<Record<(typeof VARIABLES)[number], string>> = {},
): void {
  for (const nom of VARIABLES) delete process.env[nom];
  Object.assign(process.env, valeurs);
}

export const ENV_ACTIF = {
  VAPID_PUBLIC_KEY: CLES.publicKey,
  VAPID_PRIVATE_KEY: CLES.privateKey,
  VAPID_SUBJECT: 'mailto:test@example.test',
};
export const VAPID = {
  subject: ENV_ACTIF.VAPID_SUBJECT,
  publicKey: CLES.publicKey,
  privateKey: CLES.privateKey,
};

/** Tournoi du 22 au 24 mai 2027 : fin des notifications le 25 à 6 h, heure de Paris (4 h UTC). */
export const FIN = new Date('2027-05-25T04:00:00.000Z');
export const PENDANT = new Date('2027-05-22T10:00:00.000Z');

export function makeEdition(
  p: Partial<EditionNotifications> = {},
): EditionNotifications {
  return {
    id: 3,
    etape: 'TOURNOI_DEMARRE',
    affichagePlanningPublic: true,
    jours: ['2027-05-23', '2027-05-24', '2027-05-22'].map((j) => new Date(j)),
    ...p,
  };
}

export const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/appareil-1';

export function makeReserve(
  id: number,
  envoi: Partial<EnvoiReserve['envoi']> = {},
  abonnement: Partial<NonNullable<EnvoiReserve['abonnement']>> | null = {},
): EnvoiReserve {
  const empreinte = `empreinte-${id}`;
  return {
    envoi: {
      id,
      empreinte,
      editionId: 3,
      taEquipeId: 11,
      type: 'VESTIAIRE',
      activite: 12,
      appelAt: PENDANT,
      tentatives: 1,
      ...envoi,
    },
    abonnement: abonnement && {
      empreinte,
      endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
      p256dh: 'p',
      auth: 'a',
      taEquipeId: 11,
      langue: 'fr',
      ...abonnement,
    },
  };
}
