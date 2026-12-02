import {
  ETAPES_FORMULE_SPORTIVE_MODIFIABLE,
  ETAPES_PARAMETRES_INSCRIPTION_MODIFIABLES,
  MESSAGE_FORMULE_FIGEE,
  MESSAGE_PLANNING_NON_PUBLIE,
  MESSAGE_PLANNING_PUBLIE,
  formuleSportiveModifiable,
  parametresInscriptionModifiables,
  reouvertureBloqueeParPublication,
} from './edition-regles';
import { EDITION_ETAPES, type EditionEtape } from './enums/edition-etape.enum';

const MATRICE: ReadonlyArray<[EditionEtape, boolean, boolean, boolean]> = [
  // étape, inscription modifiable, formule modifiable (non publié), formule modifiable (publié)
  ['CREEE', true, true, true],
  ['CREATION_NOUVEAU_TOURNOI', true, true, true],
  ['INSCRIPTIONS_OUVERTES', false, true, true],
  ['CLOTUREE', false, true, false],
  ['TOURNOI_DEMARRE', false, false, false],
];

describe('edition-regles', () => {
  it('couvre toutes les étapes', () => {
    expect(MATRICE.map(([e]) => e).sort()).toEqual([...EDITION_ETAPES].sort());
  });

  it.each(MATRICE)(
    '%s : inscription = %s, formule non publiée = %s, formule publiée = %s',
    (etape, inscription, formule, formulePubliee) => {
      expect(parametresInscriptionModifiables(etape)).toBe(inscription);
      expect(formuleSportiveModifiable(etape, false)).toBe(formule);
      // G3 (spec cloture-2) : seule CLOTUREE est affectée par la publication.
      expect(formuleSportiveModifiable(etape, true)).toBe(formulePubliee);
    },
  );

  it("les paramètres d'inscription ne sont jamais modifiables quand la formule ne l'est plus", () => {
    for (const etape of ETAPES_PARAMETRES_INSCRIPTION_MODIFIABLES) {
      expect(ETAPES_FORMULE_SPORTIVE_MODIFIABLE).toContain(etape);
    }
  });

  it('refuse une étape inconnue', () => {
    expect(parametresInscriptionModifiables('INCONNUE' as EditionEtape)).toBe(false);
    expect(formuleSportiveModifiable('INCONNUE' as EditionEtape, false)).toBe(false);
  });

  describe('reouvertureBloqueeParPublication (G2)', () => {
    it('bloque CLOTUREE → INSCRIPTIONS_OUVERTES quand le planning est publié', () => {
      expect(reouvertureBloqueeParPublication('CLOTUREE', 'INSCRIPTIONS_OUVERTES', true)).toBe(true);
    });

    it.each([
      ['CLOTUREE', 'INSCRIPTIONS_OUVERTES', false],
      ['INSCRIPTIONS_OUVERTES', 'CLOTUREE', true],
      ['CREEE', 'INSCRIPTIONS_OUVERTES', true],
      ['CLOTUREE', 'TOURNOI_DEMARRE', true],
    ] as const)('ne bloque pas %s → %s (publié = %s)', (depart, cible, publie) => {
      expect(reouvertureBloqueeParPublication(depart, cible, publie)).toBe(false);
    });
  });

  it('messages métier (spec cloture-2 §4)', () => {
    expect(MESSAGE_FORMULE_FIGEE).toBe(
      "La formule sportive n'est plus modifiable une fois le planning publié ou le tournoi lancé.",
    );
    expect(MESSAGE_PLANNING_PUBLIE).toBe("Dépubliez d'abord le planning.");
    expect(MESSAGE_PLANNING_NON_PUBLIE).toBe("Publiez d'abord le planning.");
  });
});
