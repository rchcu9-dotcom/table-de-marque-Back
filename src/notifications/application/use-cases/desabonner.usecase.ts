import { Injectable } from '@nestjs/common';
import { PrismaAbonnementsRepository } from '../../infrastructure/prisma-abonnements.repository';
import { PrismaEtatNotificationsReader } from '../../infrastructure/prisma-etat-notifications.reader';
import { lireEndpoint } from '../services/lire-endpoint';

@Injectable()
export class DesabonnerUseCase {
  constructor(
    private readonly reader: PrismaEtatNotificationsReader,
    private readonly abonnements: PrismaAbonnementsRepository,
  ) {}

  /** Réussit aussi si l'abonnement n'existe pas, et quand la fonction est inactive. */
  async execute(brut: string): Promise<void> {
    const { empreinte } = lireEndpoint(brut);
    if (!(await this.reader.tablesPresentes())) return;
    await this.abonnements.supprimer([empreinte]);
  }
}
