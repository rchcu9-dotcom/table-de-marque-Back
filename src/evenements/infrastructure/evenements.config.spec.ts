import { ENV_WEBHOOK } from '../__fixtures__/evenements.memoire';
import { lireConfigEvenements } from './evenements.config';

const lire = (env: Record<string, string>) => lireConfigEvenements(env);
const avecUrl = (url: string, NODE_ENV = 'development') =>
  lire({ ...ENV_WEBHOOK, EVENEMENTS_WEBHOOK_URL: url, NODE_ENV });

describe('lireConfigEvenements', () => {
  it('rien de configuré : tout est inactif, sans avertissement', () => {
    expect(lire({})).toEqual({
      jetonApi: null,
      webhook: null,
      avertissements: [],
    });
  });

  it('lit le jeton d’API et le webhook complet, espaces retirés', () => {
    expect(lire({ ...ENV_WEBHOOK, EVENEMENTS_API_TOKEN: ' abc ' })).toEqual({
      jetonApi: 'abc',
      webhook: {
        url: 'https://films.example.test/hook',
        jeton: 'jeton-webhook',
        secret: 'secret-webhook',
      },
      avertissements: [],
    });
  });

  it('jeton d’API fait d’espaces : considéré absent', () => {
    expect(lire({ EVENEMENTS_API_TOKEN: '   ' }).jetonApi).toBeNull();
  });

  it.each(Object.keys(ENV_WEBHOOK))(
    'sans %s : désactivé, avec le nom de la variable et aucune valeur',
    (nom) => {
      const { webhook, avertissements } = lire({ ...ENV_WEBHOOK, [nom]: '' });
      expect(webhook).toBeNull();
      expect(avertissements).toEqual([expect.stringContaining(nom)]);
      for (const valeur of Object.values(ENV_WEBHOOK)) {
        expect(avertissements.join()).not.toContain(valeur);
      }
    },
  );

  it.each(['http://localhost:4000/x', 'http://127.0.0.1:4000/x'])(
    '%s : admis en développement, refusé en production',
    (url) => {
      expect(avecUrl(url).webhook?.url).toBe(url);
      expect(avecUrl(url, 'production').webhook).toBeNull();
    },
  );

  it.each([
    'http://films.example.test/x',
    'http://localhost.example.test/x',
    'ftp://films.example.test/x',
    'https://moi:motdepasse@films.example.test/x',
    'pas une url',
  ])('%s : refusé', (url) => {
    const config = avecUrl(url);
    expect(config.webhook).toBeNull();
    expect(config.avertissements).toHaveLength(1);
    expect(config.avertissements[0]).not.toContain(url);
  });
});
