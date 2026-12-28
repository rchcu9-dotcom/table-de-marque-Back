import { Logger } from '@nestjs/common';
import {
  empreinteEndpoint,
  hotePourJournal,
  normaliserEndpoint,
} from '../../domain/domaines-push';
import { erreursNotifications } from '../notifications.errors';

const logger = new Logger('Notifications');

/** 400 si l'adresse n'est pas celle d'un service push connu. L'hôte refusé est journalisé seul. */
export function lireEndpoint(brut: string): {
  endpoint: string;
  empreinte: string;
} {
  const endpoint = normaliserEndpoint(brut);
  if (!endpoint) {
    logger.warn(`Adresse push refusée, hôte : ${hotePourJournal(brut)}`);
    throw erreursNotifications.adresseRefusee();
  }
  return { endpoint, empreinte: empreinteEndpoint(endpoint) };
}
