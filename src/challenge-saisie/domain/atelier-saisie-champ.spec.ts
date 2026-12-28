import {
  BORNES_TEMPS_CHAMP_MS,
  PENALITE_DEFAUT_S,
  controlerResultatChamp,
  estAtelierChamp,
  penaliteOuDefaut,
  resultatGlisseMs,
} from './atelier-saisie';

describe('Ateliers de champ (feature 1) : contrôles de saisie (critère 5)', () => {
  it('estAtelierChamp : vitesse, tir, glisse uniquement', () => {
    expect(['vitesse', 'tir', 'glisse'].every(estAtelierChamp)).toBe(true);
    expect(estAtelierChamp('gardien_gammes')).toBe(false);
    expect(estAtelierChamp('slalom')).toBe(false);
  });

  it('bornes : vitesse 8-60 s, glisse 8-90 s', () => {
    expect(BORNES_TEMPS_CHAMP_MS).toEqual({
      vitesse: { min: 8_000, max: 60_000 },
      glisse: { min: 8_000, max: 90_000 },
    });
  });

  describe('vitesse', () => {
    it.each([8_000, 14_660, 60_000])(
      '%i ms accepté (bornes incluses)',
      (tempsMs) => {
        expect(
          controlerResultatChamp('vitesse', { tempsMs, source: 'CHRONO' }),
        ).toEqual({
          ok: true,
          valeur: { atelier: 'vitesse', tempsMs, source: 'CHRONO' },
        });
      },
    );

    it.each([7_999, 60_001, 0])(
      '%i ms hors bornes → « Vérifie la saisie »',
      (tempsMs) => {
        expect(controlerResultatChamp('vitesse', { tempsMs })).toEqual({
          ok: false,
          code: 'TEMPS_HORS_BORNES',
          message: 'Vérifie la saisie (entre 8 et 60 s).',
        });
      },
    );

    it.each([undefined, null, '14,66', 14.5, Number.NaN, Infinity])(
      'temps illisible %p → TEMPS_INVALIDE',
      (tempsMs) => {
        expect(controlerResultatChamp('vitesse', { tempsMs })).toMatchObject({
          ok: false,
          code: 'TEMPS_INVALIDE',
          message: 'Temps attendu en secondes, par exemple 14,66.',
        });
      },
    );

    it('source MANUEL conservée, toute autre valeur → CHRONO', () => {
      expect(
        controlerResultatChamp('vitesse', { tempsMs: 9_000, source: 'MANUEL' }),
      ).toMatchObject({
        valeur: { source: 'MANUEL' },
      });
      expect(
        controlerResultatChamp('vitesse', { tempsMs: 9_000, source: 'xx' }),
      ).toMatchObject({
        valeur: { source: 'CHRONO' },
      });
    });
  });

  describe('tir', () => {
    it('3 tirs notés 0 à 3 acceptés (un tir à 0 est un vrai résultat)', () => {
      expect(controlerResultatChamp('tir', { tirs: [0, 3, 2] })).toEqual({
        ok: true,
        valeur: { atelier: 'tir', tirs: [0, 3, 2] },
      });
    });

    it.each([
      [[1, 2]],
      [[1, 2, 3, 0]],
      [[1, 4, 0]],
      [[1, -1, 0]],
      [[1, 1.5, 0]],
      [['1', 1, 1]],
      [undefined],
      ['123'],
    ])('tirs %p refusés → TIRS_INCOMPLETS', (tirs) => {
      expect(controlerResultatChamp('tir', { tirs })).toEqual({
        ok: false,
        code: 'TIRS_INCOMPLETS',
        message: 'Les 3 tirs doivent être notés (0, 1, 2 ou 3).',
      });
    });

    it('le tableau renvoyé est une copie', () => {
      const tirs = [1, 1, 1];
      const r = controlerResultatChamp('tir', { tirs });
      tirs[0] = 3;
      expect(r).toMatchObject({ valeur: { tirs: [1, 1, 1] } });
    });
  });

  describe('glisse & crosse', () => {
    it('temps + portes (0 par défaut)', () => {
      expect(
        controlerResultatChamp('glisse', {
          tempsMs: 18_200,
          portes: 2,
          source: 'MANUEL',
        }),
      ).toEqual({
        ok: true,
        valeur: {
          atelier: 'glisse',
          tempsMs: 18_200,
          portes: 2,
          source: 'MANUEL',
        },
      });
      expect(
        controlerResultatChamp('glisse', { tempsMs: 18_200 }),
      ).toMatchObject({
        valeur: { portes: 0, source: 'CHRONO' },
      });
    });

    it('borne haute 90 s incluse, au-delà refusé', () => {
      expect(controlerResultatChamp('glisse', { tempsMs: 90_000 }).ok).toBe(
        true,
      );
      expect(
        controlerResultatChamp('glisse', { tempsMs: 90_001 }),
      ).toMatchObject({
        code: 'TEMPS_HORS_BORNES',
        message: 'Vérifie la saisie (entre 8 et 90 s).',
      });
    });

    it.each([-1, 11, 1.5, '2'])('portes %p → PORTES_HORS_BORNES', (portes) => {
      expect(
        controlerResultatChamp('glisse', { tempsMs: 20_000, portes }),
      ).toEqual({
        ok: false,
        code: 'PORTES_HORS_BORNES',
        message: 'Portes manquées : de 0 à 10.',
      });
    });

    it('portes 0 et 10 acceptées', () => {
      expect(
        controlerResultatChamp('glisse', { tempsMs: 20_000, portes: 0 }).ok,
      ).toBe(true);
      expect(
        controlerResultatChamp('glisse', { tempsMs: 20_000, portes: 10 }).ok,
      ).toBe(true);
    });

    it('le temps est contrôlé avant les portes', () => {
      expect(
        controlerResultatChamp('glisse', { tempsMs: 1, portes: 99 }),
      ).toMatchObject({
        code: 'TEMPS_HORS_BORNES',
      });
    });
  });

  describe('résultat retenu de la glisse (jamais stocké)', () => {
    it('18,20 s + 2 portes × 5 s = 28,20 s', () => {
      expect(resultatGlisseMs(18_200, 2, 5)).toBe(28_200);
    });
    it('critère 2 : pénalité 3 s → 24,20 s ; pénalité 0 → temps brut', () => {
      expect(resultatGlisseMs(18_200, 2, 3)).toBe(24_200);
      expect(resultatGlisseMs(18_200, 2, 0)).toBe(18_200);
    });
    it('des portes négatives (donnée legacy) ne retirent rien', () => {
      expect(resultatGlisseMs(18_200, -3, 5)).toBe(18_200);
    });
  });

  describe('penaliteOuDefaut', () => {
    it.each([
      [0, 0],
      [3, 3],
      [30, 30],
      [BigInt(7), 7],
    ])('%p → %p', (v, attendu) => {
      expect(penaliteOuDefaut(v)).toBe(attendu);
    });
    it.each([null, undefined, -1, 31, 2.5, '3', Number.NaN])(
      '%p → défaut 5 s',
      (v) => {
        expect(penaliteOuDefaut(v)).toBe(PENALITE_DEFAUT_S);
      },
    );
  });
});
