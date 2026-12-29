import webpush from 'web-push';
import { makeReserve, VAPID } from '../__fixtures__/notifications.fixtures';
import { ClientPush, DELAI_TOTAL_MS } from './client-push';

const envoi = jest.spyOn(webpush, 'sendNotification');
const appareil = makeReserve(1).abonnement!;
const envoyer = () => new ClientPush().envoyer(VAPID, appareil, '{}', 540);

describe('ClientPush', () => {
  beforeEach(() => envoi.mockReset());
  afterEach(() => jest.useRealTimers());

  it('transmet l’adresse, les clés, le TTL et l’urgence', async () => {
    envoi.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    await expect(envoyer()).resolves.toEqual({ statut: 201 });
    expect(envoi).toHaveBeenCalledWith(
      { endpoint: appareil.endpoint, keys: { p256dh: 'p', auth: 'a' } },
      '{}',
      expect.objectContaining({
        vapidDetails: VAPID,
        TTL: 540,
        urgency: 'high',
        timeout: 5_000,
      }),
    );
  });

  it('connexions séparées : les annonces ne prennent pas celles des appels', async () => {
    envoi.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    const client = new ClientPush();
    for (const voie of ['APPELS', 'ANNONCES', 'APPELS'] as const) {
      await client.envoyer(VAPID, appareil, '{}', 540, voie);
    }
    const [appel, annonce, second] = envoi.mock.calls.map(([, , options]) => options!.agent);
    expect(annonce).not.toBe(appel);
    expect(second).toBe(appel);
  });

  it.each([
    ['refus HTTP', { statusCode: 410, headers: {}, endpoint: 'secret' }, { statut: 410, retryAfter: undefined }],
    ['Retry-After', { statusCode: 429, headers: { 'retry-after': '30' } }, { statut: 429, retryAfter: '30' }],
    ['erreur réseau', Object.assign(new Error('x'), { code: 'ENOTFOUND' }), { erreur: 'ENOTFOUND' }],
    ['inactivité', new Error('Socket timeout'), { erreur: 'DELAI_DEPASSE' }],
    ['erreur sans code', new TypeError('clé illisible'), { erreur: 'TypeError' }],
    ['rejet vide', undefined, { erreur: 'INCONNUE' }],
  ])('%s : ne lève pas, ne sort que le code', async (_cas, erreur, attendu) => {
    envoi.mockRejectedValue(erreur);
    await expect(envoyer()).resolves.toEqual(attendu);
  });

  it('service muet : abandonné au bout du délai total', async () => {
    jest.useFakeTimers();
    envoi.mockReturnValue(new Promise(() => {}));
    const reponse = envoyer();
    await jest.advanceTimersByTimeAsync(DELAI_TOTAL_MS);
    await expect(reponse).resolves.toEqual({ erreur: 'DELAI_DEPASSE' });
  });

  it('aucune minuterie ne reste après une réponse', async () => {
    jest.useFakeTimers();
    envoi.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
    await envoyer();
    expect(jest.getTimerCount()).toBe(0);
  });
});
