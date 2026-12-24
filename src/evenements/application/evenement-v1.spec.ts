import { a, makeLigne } from '../__fixtures__/evenements.memoire';
import { versEvenementV1 } from './evenement-v1';

describe('versEvenementV1', () => {
  it('produit exactement l’exemple du contrat (spec §3)', () => {
    const action = {
      ref: 'but:87',
      equipeId: 4,
      numeroJoueur: 9,
      numerosAssists: [11],
    };
    expect(
      versEvenementV1(
        makeLigne({
          id: 1042,
          type: 'BUT_AJOUTE',
          survenuAt: a(298),
          precisionHeure: 'CHRONO',
          enregistreAt: new Date('2027-05-15T08:06:30.120Z'),
          tempsJeuSecondes: 298,
          score1: 2,
          score2: 1,
          actionJson: JSON.stringify(action),
          envoiStatut: 'EN_ATTENTE',
          envoiTentatives: 3,
        }),
      ),
    ).toStrictEqual({
      id: 1042,
      version: 1,
      type: 'BUT_AJOUTE',
      numMatch: 12,
      survenuAt: '2027-05-15T08:04:58.000Z',
      precision: 'CHRONO',
      enregistreAt: '2027-05-15T08:06:30.120Z',
      tempsJeuSecondes: 298,
      score: { equipe1: 2, equipe2: 1 },
      action,
    });
  });

  it('action et temps de jeu null quand ils sont sans objet', () => {
    expect(
      versEvenementV1(
        makeLigne({ type: 'MATCH_ANNONCE', tempsJeuSecondes: null }),
      ),
    ).toMatchObject({ action: null, tempsJeuSecondes: null });
  });
});
