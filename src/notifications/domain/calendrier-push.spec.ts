import { finValidite, JALONS_MS, prochaineTentative } from './calendrier-push';

const APPEL = new Date('2027-05-22T10:00:00.000Z');
const a = (s: number) => new Date(APPEL.getTime() + s * 1000);

describe('calendrier des essais', () => {
  it('un appel est valable 10 min, tous les jalons sont avant', () => {
    expect(finValidite(APPEL)).toEqual(a(600));
    expect(Math.max(...JALONS_MS)).toBeLessThan(600_000);
  });

  it.each([
    ['juste après l’appel', 1, 15],
    ['pile sur un jalon : le suivant', 15, 60],
    ['après 1 min', 61, 180],
    ['après 3 min', 200, 360],
    ['après 6 min', 361, 540],
  ])('%s', (_cas, maintenant, attendu) => {
    expect(prochaineTentative(APPEL, a(maintenant))).toEqual(a(attendu));
  });

  it('plus de nouvel essai après le dernier jalon', () => {
    expect(prochaineTentative(APPEL, a(540))).toBeNull();
  });

  it('Retry-After repousse l’essai, sans jamais l’avancer', () => {
    expect(prochaineTentative(APPEL, a(1), 120_000)).toEqual(a(121));
    expect(prochaineTentative(APPEL, a(1), 2_000)).toEqual(a(15));
  });

  it('Retry-After au-delà de la validité : abandon', () => {
    expect(prochaineTentative(APPEL, a(1), 599_000)).toBeNull();
    expect(prochaineTentative(APPEL, a(1), 3_600_000)).toBeNull();
  });
});
