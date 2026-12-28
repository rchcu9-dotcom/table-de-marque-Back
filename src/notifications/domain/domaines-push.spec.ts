import {
  empreinteEndpoint,
  hotePourJournal,
  normaliserEndpoint,
} from './domaines-push';

describe('normaliserEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:DEF-1_2',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QGuabc',
    'https://db5p.notify.windows.com/w/?token=a%2fb',
  ])('accepte %s', (url) => {
    expect(normaliserEndpoint(url)).toBe(url);
  });

  it('normalise l’hôte et retire le fragment', () => {
    expect(normaliserEndpoint('https://FCM.googleapis.com:443/x#y')).toBe(
      'https://fcm.googleapis.com/x',
    );
  });

  it.each([
    ['domaine ajouté après', 'https://fcm.googleapis.com.exemple.fr/x'],
    ['domaine ajouté avant', 'https://exemple-fcm.googleapis.com/x'],
    ['suffixe sans point', 'https://xpush.apple.com/x'],
    ['suffixe seul', 'https://push.apple.com/x'],
    ['http', 'http://fcm.googleapis.com/x'],
    ['autre port', 'https://fcm.googleapis.com:8443/x'],
    ['identifiants', 'https://u:p@fcm.googleapis.com/x'],
    ['hôte réel après @', 'https://fcm.googleapis.com@exemple.fr/x'],
    ['antislash', 'https://fcm.googleapis.com\\@exemple.fr/x'],
    ['espace', ' https://fcm.googleapis.com/x'],
    ['saut de ligne', 'https://fcm.googleapis.com/x\n'],
    ['caractère non ASCII', 'https://fcm.googleapis.com/é'],
    ['adresse locale', 'https://127.0.0.1/x'],
    ['métadonnées cloud', 'https://169.254.169.254/latest'],
    ['pas une adresse', 'bonjour'],
    ['vide', ''],
  ])('refuse : %s', (_cas, url) => {
    expect(normaliserEndpoint(url)).toBeNull();
  });
});

it('hotePourJournal : l’hôte seul, borné, jamais le chemin', () => {
  expect(hotePourJournal('https://exemple.fr/secret?x=1')).toBe('exemple.fr');
  expect(hotePourJournal('secret')).toBe('adresse illisible');
  expect(
    hotePourJournal(`https://${'a.'.repeat(80)}fr/`).length,
  ).toBeLessThanOrEqual(100);
});

it('empreinteEndpoint : sha256 stable et distinct par appareil', () => {
  const e = empreinteEndpoint('https://fcm.googleapis.com/1');
  expect(e).toMatch(/^[0-9a-f]{64}$/);
  expect(empreinteEndpoint('https://fcm.googleapis.com/1')).toBe(e);
  expect(empreinteEndpoint('https://fcm.googleapis.com/2')).not.toBe(e);
});
