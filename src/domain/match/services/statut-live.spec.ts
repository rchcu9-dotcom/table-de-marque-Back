import { statutDepuisLive } from './statut-live';

describe('statutDepuisLive', () => {
  it.each([
    ['PLANIFIE', 'planned'],
    ['ANNONCE', 'planned'],
    ['EN_COURS', 'ongoing'],
    ['EN_PAUSE', 'ongoing'],
    ['TERMINE', 'ongoing'],
    ['VALIDE', 'finished'],
  ])('%s → %s', (etat, attendu) => {
    expect(statutDepuisLive(etat)).toBe(attendu);
  });
});
