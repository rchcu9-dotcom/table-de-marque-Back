import { colonnesARestaurer } from './restauration';

describe('colonnesARestaurer (annulation)', () => {
  it('ABSENT ou PRESENT : rien à restaurer', () => {
    expect(
      colonnesARestaurer({
        atelier: 'vitesse',
        nature: 'ABSENT',
        details: null,
        tempsPrecedentMs: null,
      }),
    ).toBeNull();
    expect(
      colonnesARestaurer({
        atelier: 'gardien_gammes',
        nature: 'PRESENT',
        details: null,
        tempsPrecedentMs: 5,
      }),
    ).toBeNull();
  });

  it('champ : instantané avant restauré, limité aux colonnes de l’atelier', () => {
    expect(
      colonnesARestaurer({
        atelier: 'vitesse',
        nature: 'RESULTAT',
        details: {
          avant: { timeVitesse: 15_000, tempsVitesse: '0:00:15:000', tir1: 3 },
        },
        tempsPrecedentMs: null,
      }),
    ).toEqual({ timeVitesse: 15_000, tempsVitesse: '0:00:15:000' });
  });

  it('champ : colonnes absentes de l’instantané → valeurs « non saisi »', () => {
    expect(
      colonnesARestaurer({
        atelier: 'tir',
        nature: 'RESULTAT',
        details: { avant: { tir1: 2 } },
        tempsPrecedentMs: null,
      }),
    ).toEqual({ tir1: 2, tir2: null, tir3: null });
    expect(
      colonnesARestaurer({
        atelier: 'glisse',
        nature: 'RESULTAT',
        details: null,
        tempsPrecedentMs: null,
      }),
    ).toEqual({
      timeSlalom: 0,
      tempsSlalom: '0:00:00:000',
      nbPortes: 0,
    });
    expect(
      colonnesARestaurer({
        atelier: 'vitesse',
        nature: 'RESULTAT',
        details: { avant: 'corrompu' },
        tempsPrecedentMs: null,
      }),
    ).toEqual({ timeVitesse: 0, tempsVitesse: '0:00:00:000' });
  });

  it('un NULL de l’instantané est restauré tel quel (tir non saisi)', () => {
    expect(
      colonnesARestaurer({
        atelier: 'tir',
        nature: 'RESULTAT',
        details: { avant: { tir1: null, tir2: null, tir3: null } },
        tempsPrecedentMs: null,
      }),
    ).toEqual({ tir1: null, tir2: null, tir3: null });
  });

  it('gardien : temps du RESULTAT précédent, sinon vide', () => {
    expect(
      colonnesARestaurer({
        atelier: 'gardien_gammes',
        nature: 'RESULTAT',
        details: { source: 'CHRONO' },
        tempsPrecedentMs: 21_500,
      }),
    ).toEqual({
      gardienTimeAtelier: 21_500,
      gardienTempsAtelier: '0:00:21:500',
    });
    expect(
      colonnesARestaurer({
        atelier: 'gardien_vitesse',
        nature: 'RESULTAT',
        details: null,
        tempsPrecedentMs: null,
      }),
    ).toEqual({ gardienTimeVitesse: 0, gardienTempsVitesse: '0:00:00:000' });
  });
});
