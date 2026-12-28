import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { finNotifications } from '../../domain/fin-tournoi';
import { PrismaAbonnementsRepository } from '../../infrastructure/prisma-abonnements.repository';
import { PrismaEnvoisRepository } from '../../infrastructure/prisma-envois.repository';
import { PrismaEtatNotificationsReader } from '../../infrastructure/prisma-etat-notifications.reader';
import { decrireErreur } from './decrire-erreur';

const INTERVALLE_MS = 3_600_000;

/**
 * Suppressions (Arch A8) : fin du tournoi, bascule de saison, planning reconfirmé. Aucune
 * méthode ne lève : un nettoyage raté ne doit pas faire échouer une purge ou une confirmation.
 */
@Injectable()
export class NettoyagePushService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(NettoyagePushService.name);
  private minuterie?: NodeJS.Timeout;

  constructor(
    private readonly reader: PrismaEtatNotificationsReader,
    private readonly abonnements: PrismaAbonnementsRepository,
    private readonly envois: PrismaEnvoisRepository,
  ) {}

  onApplicationBootstrap(): void {
    void this.nettoyer();
    this.minuterie = setInterval(() => void this.nettoyer(), INTERVALLE_MS);
    this.minuterie.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.minuterie);
  }

  /** Tout, une fois le tournoi terminé ; sinon les seules lignes des autres éditions. */
  async nettoyer(maintenant: Date = new Date()): Promise<void> {
    await this.sansEchec('Nettoyage des notifications', async () => {
      const edition = await this.reader.editionActive();
      if (!edition) return;
      const fin = finNotifications(edition.jours);
      await this.purger(fin && maintenant >= fin ? null : edition.id);
    });
  }

  /** Bascule de saison. */
  async viderTout(): Promise<void> {
    await this.sansEchec('Purge des notifications', () => this.purger(null));
  }

  /** Planning reconfirmé : les numéros de match changent de sens, un vrai appel passerait pour un doublon. */
  async oublierAppelsVestiaire(editionId: number): Promise<void> {
    await this.sansEchec('Oubli des appels au vestiaire', () =>
      this.envois.supprimerVestiaire(editionId),
    );
  }

  private async purger(editionAGarder: number | null): Promise<void> {
    const envois = await this.envois.purger(editionAGarder);
    const abonnements = await this.abonnements.purger(editionAGarder);
    if (envois + abonnements > 0) {
      this.logger.log(
        `Supprimés : ${abonnements} abonnement(s), ${envois} envoi(s).`,
      );
    }
  }

  private async sansEchec(
    quoi: string,
    action: () => Promise<void>,
  ): Promise<void> {
    try {
      if (estApiEnLectureSeule()) return;
      if (await this.reader.tablesPresentes()) await action();
    } catch (err) {
      this.logger.error(`${quoi} impossible : ${decrireErreur(err)}`);
    }
  }
}
