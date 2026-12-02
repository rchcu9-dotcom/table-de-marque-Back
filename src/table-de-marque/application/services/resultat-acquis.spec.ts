import { ETATS_LIVE_ACQUIS, estResultatAcquis } from './resultat-acquis';

describe('estResultatAcquis', () => {
  it('état live VALIDE : acquis', () => {
    expect(estResultatAcquis('VALIDE', '')).toBe(true);
  });

  it.each(['PLANIFIE', 'ANNONCE', 'EN_COURS', 'EN_PAUSE', 'TERMINE'])(
    'état live %s : non acquis, même si TA_MATCHS dit terminé',
    (etat) => {
      expect(estResultatAcquis(etat, 'x')).toBe(false);
    },
  );

  it.each([
    ['x', true],
    ['X', true],
    [' x ', true],
    ['c', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('sans ligne match_live, TA_MATCHS.ETAT=%p → %p (données héritées)', (etat, attendu) => {
    expect(estResultatAcquis(null, etat as string | null | undefined)).toBe(attendu);
  });

  it('feature 4 (tdm-validation-resultat-et-impact) : seul VALIDE est acquis', () => {
    // Miroir front : front/src/utils/modeOperateur.ts (ETATS_ACQUIS).
    expect([...ETATS_LIVE_ACQUIS]).toEqual(['VALIDE']);
  });
});
