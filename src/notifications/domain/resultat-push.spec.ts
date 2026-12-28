import { classerResultat, CODES_JAMAIS_LIVRE, REFUS_HTTP } from './resultat-push';

const T = new Date('2027-05-22T10:00:00.000Z');

describe('codes « jamais livré » (relançables par un rappel)', () => {
  const jamaisLivre = (code: string) =>
    CODES_JAMAIS_LIVRE.includes(code) || new RegExp(REFUS_HTTP).test(code);

  it.each(['EXPIRE', 'DESABONNE', 'ENOTFOUND', 'ECONNREFUSED', '400', '403', '429', '503'])('%s : oui', (code) => {
    expect(jamaisLivre(code)).toBe(true);
  });

  it.each(['DELAI_DEPASSE', 'ECONNRESET', 'INTERROMPU', 'ERREUR_INTERNE', '201', '302', '4030'])(
    '%s : non, l’appareil a pu être prévenu',
    (code) => {
      expect(jamaisLivre(code)).toBe(false);
    },
  );
});

describe('classerResultat', () => {
  it.each([
    [200, 'ENVOYE'],
    [201, 'ENVOYE'],
    [404, 'ABONNEMENT_MORT'],
    [410, 'ABONNEMENT_MORT'],
    [429, 'REESSAYER'],
    [500, 'REESSAYER'],
    [503, 'REESSAYER'],
    [302, 'ABANDON'],
    [400, 'ABANDON'],
    [401, 'ABANDON'],
    [403, 'ABANDON'],
    [413, 'ABANDON'],
  ])('statut %i → %s', (statut, issue) => {
    expect(classerResultat({ statut }, T)).toMatchObject({
      issue,
      code: String(statut),
    });
  });

  it.each(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH'])(
    '%s : jamais parti, on réessaie',
    (erreur) => {
      expect(classerResultat({ erreur })).toEqual({
        issue: 'REESSAYER',
        code: erreur,
      });
    },
  );

  it.each(['DELAI_DEPASSE', 'ECONNRESET', 'INCONNUE'])(
    '%s : le message a pu partir, on abandonne plutôt que de le doubler',
    (erreur) => {
      expect(classerResultat({ erreur }).issue).toBe('ABANDON');
    },
  );

  it.each([
    ['secondes', '30', 30_000],
    ['date HTTP', 'Sat, 22 May 2027 10:01:00 GMT', 60_000],
    ['date passée', 'Sat, 22 May 2027 09:00:00 GMT', 0],
    ['illisible', 'bientôt', undefined],
    ['absent', undefined, undefined],
  ])('Retry-After : %s', (_cas, retryAfter, attendreMs) => {
    expect(classerResultat({ statut: 429, retryAfter }, T)).toEqual({
      issue: 'REESSAYER',
      code: '429',
      attendreMs,
    });
  });
});
