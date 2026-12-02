import { evaluerBascule } from './bascule-preconditions';
import { makeBascule } from './__fixtures__/saison.fixtures';

const base = {
  editionId: 2,
  etapeEdition: 'CLOTUREE',
  editionActiveId: 2,
  enCours: null,
  editionProprietaireId: null,
};

describe('evaluerBascule (B4, B5)', () => {
  it('possible : édition active, à l’étape CLOTUREE, pas encore propriétaire', () => {
    expect(evaluerBascule(base)).toEqual({ possible: true });
  });

  it('BASCULE_EN_COURS_AUTRE_EDITION quand une autre édition a une bascule non terminée', () => {
    const r = evaluerBascule({
      ...base,
      enCours: makeBascule({ editionId: 5, id: 3 }),
    });
    expect(r).toMatchObject({
      possible: false,
      code: 'BASCULE_EN_COURS_AUTRE_EDITION',
      details: { basculeId: 3, editionId: 5 },
    });
  });

  it('une bascule en cours pour la même édition se reprend, quelle que soit l’étape d’édition', () => {
    expect(
      evaluerBascule({
        ...base,
        etapeEdition: 'TOURNOI_DEMARRE',
        enCours: makeBascule({ statut: 'PURGEE' }),
      }),
    ).toEqual({ possible: true });
  });

  it.each([
    'INSCRIPTIONS_OUVERTES',
    'TOURNOI_DEMARRE',
    'CREATION_NOUVEAU_TOURNOI',
  ])('BASCULE_ETAPE_INVALIDE à l’étape %s', (etapeEdition) => {
    const r = evaluerBascule({ ...base, etapeEdition });
    expect(r).toMatchObject({
      possible: false,
      code: 'BASCULE_ETAPE_INVALIDE',
    });
  });

  it('BASCULE_ETAPE_INVALIDE quand l’édition n’est pas l’édition active', () => {
    expect(evaluerBascule({ ...base, editionActiveId: 3 })).toMatchObject({
      possible: false,
      code: 'BASCULE_ETAPE_INVALIDE',
      details: { editionActiveId: 3 },
    });
  });

  it('BASCULE_DEJA_FAITE quand l’édition a déjà la main', () => {
    expect(evaluerBascule({ ...base, editionProprietaireId: 2 })).toMatchObject(
      {
        possible: false,
        code: 'BASCULE_DEJA_FAITE',
      },
    );
  });
});
