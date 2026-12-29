import type {
  ContexteAppel,
  ContexteBut,
  ContexteVestiaire,
  Langue,
  MessagePush,
} from './types';

/** Jamais de nom de joueur ni de coach : la notification s'affiche sur un écran verrouillé. */
export function construireMessage(
  contexte: ContexteAppel,
  langue: Langue,
): MessagePush {
  const { editionId, activite, taEquipeId, equipeNom } = contexte;
  const fr = langue === 'fr';
  switch (contexte.type) {
    case 'CHALLENGE_J1':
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
    case 'VESTIAIRE':
      return {
        version: 1,
        titre: fr
          ? `${equipeNom} : appel au vestiaire`
          : `${equipeNom}: called to the locker room`,
        texte: texteVestiaire(contexte, fr),
        url: `/matches/${activite}`,
        tag: `vestiaire-${editionId}-${taEquipeId}-${activite}`,
      };
    case 'REPAS':
      return {
        version: 1,
        titre: fr
          ? `${equipeNom} : repas à ${contexte.heure}`
          : `${equipeNom}: meal at ${contexte.heure}`,
        texte: fr
          ? "Le repas de l'équipe commence bientôt."
          : 'The team meal starts soon.',
        url: '/planning',
        tag: `repas-${editionId}-${taEquipeId}-${activite}`,
      };
    case 'BUT':
      return {
        version: 1,
        titre: titreBut(contexte, fr),
        texte: `${contexte.equipe1} ${contexte.score1} - ${contexte.score2} ${contexte.equipe2}`,
        url: `/matches/${contexte.numMatch}`,
        // Commun à tout le match : chaque but remplace le précédent à l'écran.
        tag: `but-${editionId}-${contexte.numMatch}`,
      };
  }
}

function texteVestiaire(
  { activite, match }: ContexteVestiaire,
  fr: boolean,
): string {
  const morceaux = [fr ? `Match n° ${activite}` : `Match no. ${activite}`];
  if (match) {
    morceaux.push(match.heure);
    if (match.adversaire) {
      morceaux.push(`${fr ? 'contre' : 'vs'} ${match.adversaire}`);
    }
  }
  return morceaux.join(', ');
}

function titreBut(
  { pourEquipeSuivie, equipeNom, adversaire }: ContexteBut,
  fr: boolean,
): string {
  if (pourEquipeSuivie) {
    return fr ? `But pour ${equipeNom} !` : `Goal for ${equipeNom}!`;
  }
  return fr ? `But de ${adversaire}` : `Goal by ${adversaire}`;
}
