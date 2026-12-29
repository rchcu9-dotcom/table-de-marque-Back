import { construireMessage } from './message-push';
import type { ContexteAppel, ContexteBut, ContexteRepas } from './types';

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
const repas: ContexteRepas = {
  type: 'REPAS',
  editionId: 3,
  activite: 40,
  taEquipeId: 11,
  equipeNom: 'Rennes',
  heure: '12:00',
};
/** But de Rennes, vu par un abonné de Rennes. */
const but: ContexteBut = {
  type: 'BUT',
  editionId: 3,
  activite: 87,
  taEquipeId: 11,
  equipeNom: 'Rennes',
  adversaire: 'Brest',
  numMatch: 12,
  pourEquipeSuivie: true,
  equipe1: 'Brest',
  score1: 1,
  score2: 2,
  equipe2: 'Rennes',
  depasse: false,
};

describe('construireMessage', () => {
  it('repas dans les deux langues', () => {
    expect(construireMessage(repas, 'fr')).toEqual({
      version: 1,
      titre: 'Rennes : repas à 12:00',
      texte: "Le repas de l'équipe commence bientôt.",
      url: '/planning',
      tag: 'repas-3-11-40',
    });
    expect(construireMessage(repas, 'en')).toMatchObject({
      titre: 'Rennes: meal at 12:00',
      texte: 'The team meal starts soon.',
    });
  });

  it('but de l’équipe suivie : score dans l’ordre du match', () => {
    expect(construireMessage(but, 'fr')).toEqual({
      version: 1,
      titre: 'But pour Rennes !',
      texte: 'Brest 1 - 2 Rennes',
      url: '/matches/12',
      tag: 'but-3-12',
    });
    expect(construireMessage(but, 'en')).toMatchObject({
      titre: 'Goal for Rennes!',
      texte: 'Brest 1 - 2 Rennes',
    });
  });

  it('but de l’adversaire', () => {
    const encaisse = { ...but, pourEquipeSuivie: false };
    expect(construireMessage(encaisse, 'fr').titre).toBe('But de Brest');
    expect(construireMessage(encaisse, 'en').titre).toBe('Goal by Brest');
  });

  it('deux buts du même match partagent le tag, jamais avec le vestiaire ni un autre match', () => {
    const tag = (c: ContexteAppel) => construireMessage(c, 'fr').tag;
    expect(tag({ ...but, activite: 88 })).toBe(tag(but));
    expect(tag({ ...but, numMatch: 13 })).not.toBe(tag(but));
    expect(tag(vestiaire)).not.toBe(tag(but));
  });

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
