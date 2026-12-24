import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { prochaineTentative, TENTATIVES_MAX } from '../domain/calendrier-envoi';
import type { LigneEvenement } from '../domain/evenement-match';
import { ClientWebhook } from '../infrastructure/client-webhook';
import {
  ConfigWebhook,
  lireConfigEvenements,
} from '../infrastructure/evenements.config';
import { PrismaEvenementsRepository } from '../infrastructure/prisma-evenements.repository';
import { versEvenementV1 } from './evenement-v1';

const ENVOIS_SIMULTANES = 5;
/** Bien au-delà du délai de réponse (5 s) : seule une instance arrêtée laisse expirer. */
const RESERVATION_MS = 30_000;
/** Réveil au plus tard : reprend les envois laissés par une autre instance. */
const REVEIL_MAX_MS = 30_000;
const REVEIL_MIN_MS = 50;

/**
 * Envoi des événements au webhook (spec §4) : au moins une fois, sans ordre garanti.
 * L'état est en base ; la réservation par mise à jour conditionnelle évite que deux
 * instances traitent le même envoi. Ne fait jamais attendre ni échouer l'appelant.
 */
@Injectable()
export class EnvoiWebhookService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EnvoiWebhookService.name);
  private minuterie?: NodeJS.Timeout;
  private enCours = false;
  private aRefaire = false;
  private arrete = false;

  constructor(
    private readonly repo: PrismaEvenementsRepository,
    private readonly client: ClientWebhook,
  ) {}

  onApplicationBootstrap(): void {
    const { avertissements } = lireConfigEvenements();
    if (avertissements.length > 0) {
      this.logger.warn(`Webhook désactivé : ${avertissements.join(' ; ')}.`);
    }
    this.declencher();
  }

  onModuleDestroy(): void {
    this.arrete = true;
    clearTimeout(this.minuterie);
  }

  /** À appeler après le commit. Retour immédiat ; sans effet si le webhook est inactif. */
  declencher(): void {
    if (this.arrete || !lireConfigEvenements().webhook) return;
    if (this.enCours) {
      this.aRefaire = true;
      return;
    }
    void this.passer();
  }

  private async passer(): Promise<void> {
    this.enCours = true;
    try {
      do {
        this.aRefaire = false;
        await this.traiterEchus();
      } while (this.aRefaire && !this.arrete);
    } catch (err) {
      this.logger.error(`Envoi des événements interrompu : ${decrire(err)}`);
    } finally {
      this.enCours = false;
    }
    await this.programmerReveil();
  }

  private async traiterEchus(): Promise<void> {
    while (!this.arrete) {
      const config = lireConfigEvenements().webhook;
      if (!config) return;
      // Petit lot relu à chaque tour : un nouvel événement n'attend pas toutes les relances.
      const lignes = await this.repo.lireAEnvoyer(
        new Date(),
        ENVOIS_SIMULTANES,
      );
      if (lignes.length === 0) return;
      const resultats = await Promise.allSettled(
        lignes.map((ligne) => this.envoyer(config, ligne)),
      );
      const echec = resultats.find((r) => r.status === 'rejected');
      if (echec) throw echec.reason;
    }
  }

  private async envoyer(
    config: ConfigWebhook,
    ligne: LigneEvenement,
  ): Promise<void> {
    // Dernière tentative interrompue par un arrêt : son résultat est inconnu, on n'insiste pas.
    if (ligne.envoiTentatives >= TENTATIVES_MAX) {
      await this.repo.conclure(ligne.id, ligne.envoiProchaineAt, {
        statut: 'ECHEC',
      });
      return;
    }

    const reservation = new Date(Date.now() + RESERVATION_MS);
    if (!(await this.repo.reserver(ligne, reservation))) return;

    const tentative = ligne.envoiTentatives + 1;
    const corps = JSON.stringify(versEvenementV1(ligne));
    const { ok, detail } = await this.client.envoyer(config, ligne.id, corps);
    if (ok) {
      await this.repo.conclure(ligne.id, reservation, {
        statut: 'ENVOYE',
        envoyeAt: new Date(),
      });
      return;
    }

    const prochaineAt = prochaineTentative(tentative, new Date());
    this.logger.warn(
      `Événement ${ligne.id} : tentative ${tentative}/${TENTATIVES_MAX} en échec (${detail})${prochaineAt ? '' : ', échec définitif'}.`,
    );
    await this.repo.conclure(
      ligne.id,
      reservation,
      prochaineAt ? { statut: 'EN_ATTENTE', prochaineAt } : { statut: 'ECHEC' },
    );
  }

  private async programmerReveil(): Promise<void> {
    let delai = REVEIL_MAX_MS;
    try {
      const echeance = await this.repo.prochaineEcheance();
      if (echeance) {
        delai = Math.min(
          REVEIL_MAX_MS,
          Math.max(REVEIL_MIN_MS, echeance.getTime() - Date.now()),
        );
      }
    } catch (err) {
      this.logger.error(`Échéance des envois illisible : ${decrire(err)}`);
    }
    clearTimeout(this.minuterie);
    if (this.arrete) return;
    this.minuterie = setTimeout(() => this.declencher(), delai);
    this.minuterie.unref();
  }
}

function decrire(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
