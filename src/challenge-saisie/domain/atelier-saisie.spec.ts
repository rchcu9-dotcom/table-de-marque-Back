import {
  ATELIER_J1_PUBLIC,
  BORNES_TEMPS_MS,
  COLONNES_TA,
  controlerTemps,
  estAtelierGardien,
} from './atelier-saisie';

describe('atelier-saisie', () => {
  it('reconnaît les ateliers gardiens', () => {
    expect(estAtelierGardien('gardien_gammes')).toBe(true);
    expect(estAtelierGardien('gardien_vitesse')).toBe(true);
    expect(estAtelierGardien('vitesse')).toBe(false);
    expect(estAtelierGardien('gardien_arret')).toBe(false);
  });

  it('gammes chronométrées = colonnes ATELIER (ex-« Arrêt gardien »), sans buts ni total', () => {
    expect(COLONNES_TA.gardien_gammes).toEqual({
      time: 'gardienTimeAtelier',
      temps: 'gardienTempsAtelier',
    });
    expect(COLONNES_TA.gardien_vitesse).toEqual({
      time: 'gardienTimeVitesse',
      temps: 'gardienTempsVitesse',
    });
    expect(ATELIER_J1_PUBLIC).toEqual({
      gardien_gammes: 'gardien_arret',
      gardien_vitesse: 'gardien_vitesse',
    });
  });

  it('bornes : 8-90 s gammes, 8-60 s vitesse', () => {
    expect(BORNES_TEMPS_MS.gardien_gammes).toEqual({ min: 8_000, max: 90_000 });
    expect(BORNES_TEMPS_MS.gardien_vitesse).toEqual({
      min: 8_000,
      max: 60_000,
    });
  });

  describe('controlerTemps', () => {
    it.each([
      ['gardien_gammes', 8_000],
      ['gardien_gammes', 90_000],
      ['gardien_vitesse', 14_660],
      ['gardien_vitesse', 60_000],
    ] as const)('%s %i ms accepté (bornes incluses)', (atelier, ms) => {
      expect(controlerTemps(atelier, ms)).toEqual({ ok: true });
    });

    it.each([
      ['gardien_gammes', 7_999],
      ['gardien_gammes', 90_001],
      ['gardien_vitesse', 60_001],
      ['gardien_vitesse', 0],
    ] as const)('%s %i ms refusé : « Vérifie la saisie »', (atelier, ms) => {
      const r = controlerTemps(atelier, ms);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe('TEMPS_HORS_BORNES');
        expect(r.message).toMatch(/^Vérifie la saisie/);
      }
    });

    it.each([[14.5], [NaN], [Infinity], ['14660'], [null]])(
      'valeur non entière ou non numérique %p : TEMPS_INVALIDE avec le format attendu',
      (v) => {
        const r = controlerTemps('gardien_vitesse', v);
        expect(r.ok).toBe(false);
        if (!r.ok) {
          expect(r.code).toBe('TEMPS_INVALIDE');
          expect(r.message).toContain('14,66');
        }
      },
    );
  });
});
