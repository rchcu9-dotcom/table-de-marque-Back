import { createHmac } from 'crypto';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { ClientWebhook, DELAI_REPONSE_MS } from './client-webhook';

type Recu = { url?: string; entetes: http.IncomingHttpHeaders; corps: string };

describe('ClientWebhook (serveur HTTP local)', () => {
  let serveur: http.Server;
  let base: string;
  let recus: Recu[];
  let repondre: (res: http.ServerResponse) => void;
  const client = new ClientWebhook();
  const envoyer = (chemin = '/hook') =>
    client.envoyer(
      { url: `${base}${chemin}`, jeton: 'jeton-w', secret: 'secret-w' },
      1042,
      CORPS,
    );
  const CORPS = '{"id":1042,"nom":"é"}';

  beforeAll(async () => {
    serveur = http.createServer((req, res) => {
      let corps = '';
      req.setEncoding('utf8');
      req.on('data', (d) => (corps += d));
      req.on('end', () => {
        recus.push({ url: req.url, entetes: req.headers, corps });
        repondre(res);
      });
    });
    await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  });
  beforeEach(() => {
    recus = [];
    repondre = (res) => res.writeHead(204).end();
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    serveur.closeAllConnections();
    await new Promise((r) => serveur.close(r));
  });

  it('critère 10 : corps intact, jeton, id et signature vérifiable par le destinataire', async () => {
    expect(await envoyer()).toEqual({ ok: true, detail: 'HTTP 204' });

    const { entetes, corps } = recus[0];
    expect(corps).toBe(CORPS);
    expect(entetes.authorization).toBe('Bearer jeton-w');
    expect(entetes['content-type']).toBe('application/json');
    expect(entetes['x-rchc-evenement-id']).toBe('1042');
    const horodatage = entetes['x-rchc-horodatage'] as string;
    expect(Math.abs(Date.now() / 1000 - Number(horodatage))).toBeLessThan(5);
    // Recalcul indépendant, comme dans la documentation de l'intégrateur.
    expect(entetes['x-rchc-signature']).toBe(
      'sha256=' +
        createHmac('sha256', 'secret-w')
          .update(`${horodatage}.${corps}`)
          .digest('hex'),
    );
  });

  it.each([400, 401, 500, 503])('HTTP %i : échec', async (code) => {
    repondre = (res) => res.writeHead(code).end('détail');
    expect(await envoyer()).toEqual({ ok: false, detail: `HTTP ${code}` });
  });

  it.each([301, 302, 307, 308])(
    'redirection %i : échec, jamais suivie',
    async (code) => {
      repondre = (res) =>
        res.writeHead(code, { Location: `${base}/ailleurs` }).end();
      expect(await envoyer()).toEqual({ ok: false, detail: `HTTP ${code}` });
      expect(recus.map((r) => r.url)).toEqual(['/hook']);
    },
  );

  it('sans réponse dans le délai de 5 s : échec', async () => {
    expect(DELAI_REPONSE_MS).toBe(5_000);
    const vrai = AbortSignal.timeout.bind(AbortSignal);
    const espion = jest
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => vrai(100));
    repondre = () => undefined;

    // Le nom exact de l'erreur est contrôlé par smoke-evenements.ts : dans le bac à sable
    // de Jest, l'erreur de fetch n'est pas une instance de son `Error`.
    expect((await envoyer()).ok).toBe(false);
    expect(espion).toHaveBeenCalledWith(5_000);
  });

  it('destinataire arrêté : échec sans exception, sans divulguer l’adresse', async () => {
    const resultat = await client.envoyer(
      { url: 'http://127.0.0.1:1/secret', jeton: 'j', secret: 's' },
      1,
      '{}',
    );
    expect(resultat.ok).toBe(false);
    expect(resultat.detail).not.toMatch(/127\.0\.0\.1|secret/);
  });
});
