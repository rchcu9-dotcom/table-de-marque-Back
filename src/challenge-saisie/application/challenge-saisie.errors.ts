import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';

const corps = (statusCode: number, code: string, message: string) => ({
  statusCode,
  code,
  message,
});

export const erreurs = {
  indisponible: () =>
    new ServiceUnavailableException(
      corps(
        503,
        'CHALLENGE_SAISIE_INDISPONIBLE',
        'La saisie du challenge est indisponible : la table challenge_saisies est absente.',
      ),
    ),
  aucuneEdition: () =>
    new ConflictException(
      corps(409, 'CHALLENGE_NON_DEMARRE', 'Aucune édition active.'),
    ),
  nonDemarre: () =>
    new ConflictException(
      corps(
        409,
        'CHALLENGE_NON_DEMARRE',
        'Le tournoi n’est pas démarré : la saisie du challenge n’est pas ouverte.',
      ),
    ),
  joueurInconnu: (id: number) =>
    new NotFoundException(
      corps(404, 'JOUEUR_INCONNU', `Joueur ${id} introuvable.`),
    ),
  equipeInconnue: (id: number) =>
    new NotFoundException(
      corps(404, 'EQUIPE_INCONNUE', `Équipe ${id} introuvable.`),
    ),
  horsPoste: () =>
    new UnprocessableEntityException(
      corps(422, 'ATELIER_HORS_POSTE', 'Cet atelier est réservé aux gardiens.'),
    ),
  temps: (code: string, message: string) =>
    new UnprocessableEntityException(corps(422, code, message)),

  // ===== Feature 1 =====
  passagesIndisponibles: () =>
    new ServiceUnavailableException(
      corps(
        503,
        'CHALLENGE_PASSAGES_INDISPONIBLE',
        'Le fil des équipes est indisponible : la migration challenge_passages n’est pas appliquée.',
      ),
    ),
  parametresIndisponibles: () =>
    new ServiceUnavailableException(
      corps(
        503,
        'CHALLENGE_PARAMETRES_INDISPONIBLES',
        'Les pénalités du challenge ne sont pas modifiables : la migration n’est pas appliquée.',
      ),
    ),
  passageIncomplet: (joueurs: number[], gardiens: number[]) =>
    new ConflictException({
      ...corps(
        409,
        'PASSAGE_INCOMPLET',
        'Passage incomplet : chaque joueur doit avoir ses ateliers saisis ou être marqué absent.',
      ),
      joueurs,
      gardiens,
    }),
  annulation: (code: string) =>
    code === 'ANNULATION_EXPIREE'
      ? new ConflictException(
          corps(
            409,
            code,
            'Le délai d’annulation est dépassé. Corrige depuis la fiche du joueur.',
          ),
        )
      : code === 'SAISIE_DEPASSEE'
        ? new ConflictException(
            corps(
              409,
              code,
              'Une saisie plus récente existe pour ce joueur et cet atelier.',
            ),
          )
        : code === 'DEJA_ANNULEE'
          ? new ConflictException(
              corps(409, code, 'Cette saisie est déjà annulée.'),
            )
          : new ConflictException(
              corps(
                409,
                'NON_ANNULABLE',
                'Cette saisie ne peut pas être annulée.',
              ),
            ),
  saisieInconnue: (id: number) =>
    new NotFoundException(
      corps(404, 'SAISIE_INCONNUE', `Saisie ${id} introuvable.`),
    ),
  editionInconnue: (id: number) =>
    new NotFoundException(
      corps(404, 'EDITION_INCONNUE', `Édition ${id} introuvable.`),
    ),
  champ: (code: string, message: string) =>
    new UnprocessableEntityException(corps(422, code, message)),
  reserveChamp: () =>
    new UnprocessableEntityException(
      corps(
        422,
        'ATELIER_HORS_POSTE',
        'Les gardiens passent leurs propres ateliers.',
      ),
    ),
  // ===== Feature 3 : finales vitesse J2 =====
  finalesIndisponibles: () =>
    new ServiceUnavailableException(
      corps(
        503,
        'CHALLENGE_SAISIE_INDISPONIBLE',
        'La saisie des finales est indisponible : la migration challenge_finales n’est pas appliquée.',
      ),
    ),
  finalesImpossibles: (nb: number, min: number) =>
    new ConflictException(
      corps(
        409,
        'FINALES_IMPOSSIBLES',
        `Finales impossibles pour l’instant : ${nb} qualifié(s) au J1, il en faut au moins ${min}.`,
      ),
    ),
  courseInconnue: (tour: string, numero: number) =>
    new NotFoundException(
      corps(404, 'COURSE_INCONNUE', `Course ${tour}${numero} inconnue.`),
    ),
  courseEnAttente: () =>
    new ConflictException(
      corps(
        409,
        'COURSE_EN_ATTENTE',
        'Cette course attend les résultats du tour précédent.',
      ),
    ),
  courseDejaValidee: () =>
    new ConflictException(
      corps(
        409,
        'COURSE_DEJA_VALIDEE',
        'Cette course est déjà validée. Rouvre-la pour la corriger.',
      ),
    ),
  courseNonValidee: () =>
    new ConflictException(
      corps(
        409,
        'COURSE_NON_VALIDEE',
        'Cette course n’est pas validée : il n’y a rien à rouvrir.',
      ),
    ),
  arrivees: (code: string, message: string) =>
    new UnprocessableEntityException(corps(422, code, message)),

  // ===== Feature 4 : mitraillette J2 =====
  buts: (code: string, message: string) =>
    new UnprocessableEntityException(corps(422, code, message)),

  penaliteInvalide: () =>
    new UnprocessableEntityException(
      corps(
        422,
        'PENALITE_INVALIDE',
        'Pénalité : un nombre entier de secondes, de 0 à 30.',
      ),
    ),
};
