import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { heureEnvoiRepas } from '../../domain/fenetre-repas';
import { PrismaEnvoisRepository } from '../../infrastructure/prisma-envois.repository';
import { PrismaRepasReader } from '../../infrastructure/prisma-repas.reader';
import { decrireErreur } from './decrire-erreur';
import { EnvoiPushService } from './envoi-push.service';
import { EtatNotificationsService } from './etat-notifications.service';

const INTERVALLE_MS = 30_000;

/**
 * Annonce des repas à heure fixe (ADR-010) : il n'existe pas d'appel au repas, c'est l'horaire du
 * planning qui déclenche l'envoi. Demande une instance toujours active pendant le tournoi.
 * Chaque passage peut refaire le précédent sans créer de doublon, même avec plusieurs instances.
 */
@Injectable()
export class SurveillanceRepasService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SurveillanceRepasService.name);
  private minuterie?: NodeJS.Timeout;
  private enCours = false;

  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly repas: PrismaRepasReader,
    private readonly envois: PrismaEnvoisRepository,
    private readonly envoi: EnvoiPushService,
  ) {}

  onApplicationBootstrap(): void {
    void this.passer();
    this.minuterie = setInterval(() => void this.passer(), INTERVALLE_MS);
    this.minuterie.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.minuterie);
  }

  /** Ne lève jamais : une erreur va au journal, le passage suivant réessaie. */
  async passer(): Promise<void> {
    if (this.enCours || estApiEnLectureSeule()) return;
    this.enCours = true;
    try {
      await this.annoncerRepasDus();
    } catch (err) {
      this.logger.error(
        `Annonce des repas interrompue : ${decrireErreur(err)}`,
      );
    } finally {
      this.enCours = false;
    }
  }

  private async annoncerRepasDus(): Promise<void> {
    const actif = await this.etat.actif();
    if (!actif) return;
    const dus = await this.repas.repasDus(actif.editionId, new Date());
    if (dus.length === 0) return;
    for (const { creneauId, taEquipeId, debut } of dus) {
      await this.envois.annoncer(actif.editionId, {
        type: 'REPAS',
        activite: creneauId,
        taEquipeIds: [taEquipeId],
        // Heure prévue et non heure du passage : la validité s'arrête 5 minutes avant le repas.
        appelAt: heureEnvoiRepas(debut),
      });
    }
    this.envoi.declencher('ANNONCES');
  }
}
