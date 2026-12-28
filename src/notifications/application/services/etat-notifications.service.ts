import { Injectable } from '@nestjs/common';
import { planningPublie } from '@/planning/domain/structure/structure-commun';
import { finNotifications } from '../../domain/fin-tournoi';
import {
  EditionNotifications,
  PrismaEtatNotificationsReader,
} from '../../infrastructure/prisma-etat-notifications.reader';
import { ClesVapid, lireConfigPush } from '../../infrastructure/push.config';

const DUREE_CACHE_MS = 30_000;

export type EtatActif = { editionId: number; vapid: ClesVapid };

/**
 * La fonction est active si : clés VAPID valides, tables présentes, planning public, tournoi
 * non terminé. Sinon l'option est masquée côté front, et rien d'autre ne change.
 */
@Injectable()
export class EtatNotificationsService {
  private cache?: { edition: EditionNotifications | null; expire: number };

  constructor(private readonly reader: PrismaEtatNotificationsReader) {}

  /** null : fonction inactive. */
  async actif(maintenant: Date = new Date()): Promise<EtatActif | null> {
    const { vapid } = lireConfigPush();
    if (!vapid || !(await this.reader.tablesPresentes())) return null;
    const edition = await this.editionEnCache(maintenant);
    if (
      !edition ||
      !planningPublie(edition.etape, edition.affichagePlanningPublic)
    ) {
      return null;
    }
    const fin = finNotifications(edition.jours);
    if (!fin || maintenant >= fin) return null;
    return { editionId: edition.id, vapid };
  }

  private async editionEnCache(
    maintenant: Date,
  ): Promise<EditionNotifications | null> {
    if (!this.cache || this.cache.expire <= maintenant.getTime()) {
      this.cache = {
        edition: await this.reader.editionActive(),
        expire: maintenant.getTime() + DUREE_CACHE_MS,
      };
    }
    return this.cache.edition;
  }
}
