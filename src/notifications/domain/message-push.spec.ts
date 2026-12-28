import { construireMessage } from './message-push';
import type { ContexteAppel } from './types';

const vestiaire: ContexteAppel = {
  type: 'VESTIAIRE',
  editionId: 3,
  activite: 12,
  taEquipeId: 11,
  equipeNom: 'Rennes',
  match: { heure: '14:30', adversaire: 'Brest' },
};
const challenge: ContexteAppel = {
  type: 'CHALLENGE_J1',
  editionId: 3,
  activite: 0,
  taEquipeId: 11,
  equipeNom: 'Rennes',
};

describe('construireMessage', () => {
  it('vestiaire en français', () => {
    expect(construireMessage(vestiaire, 'fr')).toEqual({
      version: 1,
      titre: 'Rennes : appel au vestiaire',
      texte: 'Match n° 12, 14:30, contre Brest',
      url: '/matches/12',
      tag: 'vestiaire-3-11-12',
    });
  });

  it('vestiaire en anglais', () => {
    expect(construireMessage(vestiaire, 'en')).toMatchObject({
      titre: 'Rennes: called to the locker room',
      texte: 'Match no. 12, 14:30, vs Brest',
    });
  });

  it('adversaire inconnu ou match absent : rien d’inventé', () => {
    const sans = { ...vestiaire, match: { heure: '14:30', adversaire: null } };
    expect(construireMessage(sans, 'fr').texte).toBe('Match n° 12, 14:30');
    expect(
      construireMessage({ ...vestiaire, match: undefined }, 'fr').texte,
    ).toBe('Match n° 12');
  });

  it('challenge dans les deux langues', () => {
    expect(construireMessage(challenge, 'fr')).toEqual({
      version: 1,
      titre: 'Rennes : appel au challenge',
      texte: "L'équipe est attendue au challenge.",
      url: '/challenge',
      tag: 'challenge-3-11',
    });
    expect(construireMessage(challenge, 'en')).toMatchObject({
      titre: 'Rennes: called to the challenge',
      texte: 'The team is expected at the challenge.',
    });
  });

  it('le tag distingue équipes, matchs et activités', () => {
    const tags = [
      vestiaire,
      { ...vestiaire, activite: 13 },
      { ...vestiaire, taEquipeId: 10 },
      challenge,
    ].map((c) => construireMessage(c, 'fr').tag);
    expect(new Set(tags).size).toBe(4);
  });
});
