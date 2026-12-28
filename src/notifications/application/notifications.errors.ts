import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

export const erreursNotifications = {
  inactives: () =>
    new ServiceUnavailableException({
      code: 'NOTIFICATIONS_INACTIVES',
      message: 'Les notifications ne sont pas disponibles.',
    }),
  complet: () =>
    new ServiceUnavailableException({
      code: 'NOTIFICATIONS_COMPLET',
      message: 'Le nombre maximal d’appareils abonnés est atteint.',
    }),
  adresseRefusee: () =>
    new BadRequestException({
      code: 'ADRESSE_PUSH_REFUSEE',
      message: 'Adresse de notification refusée.',
    }),
  equipeInconnue: () =>
    new NotFoundException({
      code: 'EQUIPE_INCONNUE',
      message: 'Équipe inconnue.',
    }),
};
