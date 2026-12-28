import type { ContexteAppel, Langue, MessagePush } from './types';

/** Jamais de nom de joueur ni de coach : la notification s'affiche sur un écran verrouillé. */
export function construireMessage(
  contexte: ContexteAppel,
  langue: Langue,
): MessagePush {
  const { type, editionId, activite, taEquipeId, equipeNom, match } = contexte;
  const fr = langue === 'fr';
  if (type === 'CHALLENGE_J1') {
    return {
      version: 1,
      titre: fr
        ? `${equipeNom} : appel au challenge`
        : `${equipeNom}: called to the challenge`,
      texte: fr
        ? "L'équipe est attendue au challenge."
        : 'The team is expected at the challenge.',
      url: '/challenge',
      tag: `challenge-${editionId}-${taEquipeId}`,
    };
  }
  const morceaux = [fr ? `Match n° ${activite}` : `Match no. ${activite}`];
  if (match) {
    morceaux.push(match.heure);
    if (match.adversaire) {
      morceaux.push(`${fr ? 'contre' : 'vs'} ${match.adversaire}`);
    }
  }
  return {
    version: 1,
    titre: fr
      ? `${equipeNom} : appel au vestiaire`
      : `${equipeNom}: called to the locker room`,
    texte: morceaux.join(', '),
    url: `/matches/${activite}`,
    tag: `vestiaire-${editionId}-${taEquipeId}-${activite}`,
  };
}
