import {
  ateliersNonSaisis,
  construireFicheGardien,
  etatAtelier,
  fichePassee,
  gardiensPassageComplet,
  statutFicheGardien,
  trierParNumero,
  type EtatAtelier,
} from './fiche-gardien';

const SAISI = (ms = 15_000): EtatAtelier => ({
  statut: 'SAISI',
  tempsMs: ms,
  saisieId: 1,
});
const A_PASSER: EtatAtelier = {
  statut: 'A_PASSER',
  tempsMs: null,
  saisieId: null,
};
const ABSENT: EtatAtelier = { statut: 'ABSENT', tempsMs: null, saisieId: 2 };

const fiche = (gammes: number | null, vitesse: number | null, dernieres = {}) =>
  construireFicheGardien({
    taJoueurId: 7,
    numero: 1,
    prenom: 'Léo',
    nom: 'Martin',
    tempsRetenus: { gardien_gammes: gammes, gardien_vitesse: vitesse },
    dernieres,
  });

describe('fiche-gardien', () => {
  describe('etatAtelier', () => {
    it('temps retenu > 0 → SAISI (fait foi, même sans trace legacy)', () => {
      expect(etatAtelier(14_660, undefined)).toEqual({
        statut: 'SAISI',
        tempsMs: 14_660,
        saisieId: null,
      });
    });

    it('SAISI avec la trace RESULTAT la plus récente', () => {
      expect(
        etatAtelier(14_660, { nature: 'RESULTAT', saisieId: 42 }).saisieId,
      ).toBe(42);
    });

    it('temps retenu > 0 prime sur une trace ABSENT', () => {
      expect(
        etatAtelier(14_660, { nature: 'ABSENT', saisieId: 9 }).statut,
      ).toBe('SAISI');
    });

    it('pas de temps + dernière trace ABSENT → ABSENT', () => {
      expect(etatAtelier(0, { nature: 'ABSENT', saisieId: 9 })).toEqual({
        statut: 'ABSENT',
        tempsMs: null,
        saisieId: 9,
      });
    });

    it('pas de temps + PRESENT (« Le faire passer ») ou aucune trace → A_PASSER', () => {
      expect(etatAtelier(0, { nature: 'PRESENT', saisieId: 10 }).statut).toBe(
        'A_PASSER',
      );
      expect(etatAtelier(null, undefined).statut).toBe('A_PASSER');
      expect(etatAtelier(undefined, undefined).statut).toBe('A_PASSER');
    });
  });

  describe('statutFicheGardien', () => {
    it.each([
      [A_PASSER, A_PASSER, 'A_PASSER'],
      [SAISI(), A_PASSER, 'UN_SUR_DEUX'],
      [A_PASSER, SAISI(), 'UN_SUR_DEUX'],
      [SAISI(), SAISI(), 'COMPLET'],
      [ABSENT, ABSENT, 'ABSENT'],
      [SAISI(), ABSENT, 'ABSENT'],
      [ABSENT, A_PASSER, 'A_PASSER'],
    ])('%o / %o → %s', (gammes, vitesse, attendu) => {
      expect(
        statutFicheGardien({
          gardien_gammes: gammes,
          gardien_vitesse: vitesse,
        }),
      ).toBe(attendu);
    });
  });

  describe('construireFicheGardien', () => {
    it('statuts « à passer », « 1 atelier sur 2 », « 2 ateliers saisis »', () => {
      expect(fiche(0, 0).statut).toBe('A_PASSER');
      expect(fiche(20_000, 0).statut).toBe('UN_SUR_DEUX');
      const complete = fiche(20_000, 14_660);
      expect(complete.statut).toBe('COMPLET');
      expect(complete.absent).toBe(false);
      expect(complete.ateliers.gardien_gammes.tempsMs).toBe(20_000);
      expect(complete.ateliers.gardien_vitesse.tempsMs).toBe(14_660);
    });

    it('absent marqué sur les ateliers non saisis', () => {
      const f = fiche(20_000, 0, {
        gardien_vitesse: { nature: 'ABSENT', saisieId: 3 },
      });
      expect(f.statut).toBe('ABSENT');
      expect(f.absent).toBe(true);
      expect(f.ateliers.gardien_gammes.statut).toBe('SAISI');
    });

    it('recopie l’identité', () => {
      expect(fiche(0, 0)).toMatchObject({
        taJoueurId: 7,
        numero: 1,
        prenom: 'Léo',
        nom: 'Martin',
      });
    });
  });

  describe('règle « Terminer le passage » côté gardiens (critère 2)', () => {
    it('chaque gardien doit avoir ses 2 temps ou être absent', () => {
      expect(fichePassee({ statut: 'COMPLET' })).toBe(true);
      expect(fichePassee({ statut: 'ABSENT' })).toBe(true);
      expect(fichePassee({ statut: 'UN_SUR_DEUX' })).toBe(false);
      expect(fichePassee({ statut: 'A_PASSER' })).toBe(false);
      expect(
        gardiensPassageComplet([{ statut: 'COMPLET' }, { statut: 'ABSENT' }]),
      ).toBe(true);
      expect(
        gardiensPassageComplet([
          { statut: 'COMPLET' },
          { statut: 'UN_SUR_DEUX' },
        ]),
      ).toBe(false);
    });

    it('équipe sans gardien : rien ne bloque', () => {
      expect(gardiensPassageComplet([])).toBe(true);
    });
  });

  it('ateliersNonSaisis : ateliers à passer ou absents', () => {
    expect(ateliersNonSaisis(fiche(20_000, 0))).toEqual(['gardien_vitesse']);
    expect(ateliersNonSaisis(fiche(0, 0))).toEqual([
      'gardien_gammes',
      'gardien_vitesse',
    ]);
    expect(ateliersNonSaisis(fiche(20_000, 15_000))).toEqual([]);
  });

  it('trierParNumero : numéro croissant puis nom', () => {
    const tries = trierParNumero([
      { numero: 30, nom: 'B' },
      { numero: 1, nom: 'Z' },
      { numero: 30, nom: 'A' },
    ]);
    expect(tries.map((f) => `${f.numero}${f.nom}`)).toEqual([
      '1Z',
      '30A',
      '30B',
    ]);
  });
});
