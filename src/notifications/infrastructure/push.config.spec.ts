import webpush from 'web-push';
import { CLES, ENV_ACTIF, VAPID } from '../__fixtures__/notifications.fixtures';
import { limiteRequetes, lireConfigPush } from './push.config';

describe('lireConfigPush', () => {
  it('trois variables valides : active', () => {
    expect(lireConfigPush(ENV_ACTIF)).toEqual({
      vapid: VAPID,
      avertissements: [],
    });
    expect(
      lireConfigPush({ ...ENV_ACTIF, VAPID_SUBJECT: 'https://exemple.fr' }).vapid,
    ).not.toBeNull();
  });

  it('rien de configuré : inactive, sans avertissement', () => {
    expect(lireConfigPush({})).toEqual({ vapid: null, avertissements: [] });
    expect(lireConfigPush({ VAPID_PUBLIC_KEY: ' ' }).avertissements).toEqual([]);
  });

  it.each([
    ['clé publique absente', { VAPID_PUBLIC_KEY: '' }, /VAPID_PUBLIC_KEY/],
    ['clé publique tronquée', { VAPID_PUBLIC_KEY: CLES.publicKey.slice(4) }, /VAPID_PUBLIC_KEY/],
    ['clé publique en base64 classique', { VAPID_PUBLIC_KEY: `${CLES.publicKey.slice(1)}+` }, /VAPID_PUBLIC_KEY/],
    ['clé privée absente', { VAPID_PRIVATE_KEY: '' }, /VAPID_PRIVATE_KEY/],
    ['contact sans mailto', { VAPID_SUBJECT: 'a@b.fr' }, /VAPID_SUBJECT/],
    ['contact en http', { VAPID_SUBJECT: 'http://exemple.fr' }, /VAPID_SUBJECT/],
    ['paire mélangée', { VAPID_PRIVATE_KEY: webpush.generateVAPIDKeys().privateKey }, /paire/],
    ['clé privée hors courbe', { VAPID_PRIVATE_KEY: Buffer.alloc(32).toString('base64url') }, /paire/],
  ])('%s : inactive avec un avertissement', (_cas, change, attendu) => {
    const { vapid, avertissements } = lireConfigPush({ ...ENV_ACTIF, ...change });
    expect(vapid).toBeNull();
    expect(avertissements).toEqual([expect.stringMatching(attendu)]);
    // Aucune valeur de clé dans un message journalisé.
    expect(avertissements.join()).not.toContain(CLES.privateKey);
  });
});

it.each([
  [undefined, 60],
  ['', 60],
  ['0', 60],
  ['-5', 60],
  ['abc', 60],
  ['10', 10],
])('limiteRequetes : %s → %i', (valeur, attendu) => {
  expect(limiteRequetes({ NOTIFICATIONS_THROTTLE_LIMIT: valeur })).toBe(attendu);
});
