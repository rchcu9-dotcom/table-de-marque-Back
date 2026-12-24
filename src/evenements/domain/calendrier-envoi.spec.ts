import { a, T0 } from '../__fixtures__/evenements.memoire';
import { prochaineTentative, TENTATIVES_MAX } from './calendrier-envoi';

describe('prochaineTentative (spec §4)', () => {
  it.each([
    [1, 5],
    [2, 30],
    [3, 120],
    [4, 600],
    [5, 1800],
  ])('après %i tentative(s) : relance dans %i s', (faites, secondes) => {
    expect(prochaineTentative(faites, T0)).toEqual(a(secondes));
  });

  it('cinq relances, puis échec définitif', () => {
    expect(TENTATIVES_MAX).toBe(6);
    expect(prochaineTentative(6, T0)).toBeNull();
    expect(prochaineTentative(7, T0)).toBeNull();
  });
});
