import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { estApiEnLectureSeule } from '@/infrastructure/http/read-only.util';
import { finValidite, prochaineTentative } from '../../domain/calendrier-push';
import { normaliserEndpoint } from '../../domain/domaines-push';
import { construireMessage } from '../../domain/message-push';
import {
  classerResultat,
  CODE_DESABONNE,
  CODE_EXPIRE,
  ResultatPush,
} from '../../domain/resultat-push';
import type { ContexteAppel } from '../../domain/types';
import { ClientPush } from '../../infrastructure/client-push';
import { PrismaAbonnementsRepository } from '../../infrastructure/prisma-abonnements.repository';
import { PrismaContexteAppelReader } from '../../infrastructure/prisma-contexte-appel.reader';
import {
  Conclusion,
  EnvoiReserve,
  PrismaEnvoisRepository,
} from '../../infrastructure/prisma-envois.repository';
import { ClesVapid, lireConfigPush } from '../../infrastructure/push.config';
import { decrireErreur } from './decrire-erreur';
import { EtatNotificationsService } from './etat-notifications.service';
import { pause } from './pause';

/** Lots : une écriture par appareil occuperait le pool de connexions, partagé avec la saisie des scores. */
export const TAILLE_LOT = 50;
/** Un service push muet ne doit pas retarder les appareils des autres lots. */
export const LOTS_SIMULTANES = 4;
/** Bien au-delà du délai total d'un envoi (10 s) : seul un arrêt brutal la laisse expirer. */
const RESERVATION_MS = 30_000;
/** Réveil au plus tard : reprend les essais laissés par une autre instance. */
const REVEIL_MAX_MS = 60_000;
const REVEIL_MIN_MS = 50;
/** Après une erreur de base : 5 s, puis le double à chaque échec, sans dépasser REVEIL_MAX_MS. */
const REPRISE_APRES_ERREUR_MS = 5_000;
const PAUSE_SECOND_ESSAI_MS = 250;

/** Envois réservés dont rien n'est encore parti. */
type LotPret = {
  jeton: string;
  lot: EnvoiReserve[];
  contextes: Map<string, ContexteAppel | null>;
};

/**
 * File d'envoi (ADR-010) : au plus une notification par appareil et par appel. L'état est en
 * base, la réservation évite que deux instances traitent le même envoi. Ne fait jamais
 * attendre ni échouer l'appelant.
 */
@Injectable()
export class EnvoiPushService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(EnvoiPushService.name);
  private minuterie?: NodeJS.Timeout;
  private enCours = false;
  private aRefaire = false;
  private arrete = false;
  private echecsDeSuite = 0;

  constructor(
    private readonly etat: EtatNotificationsService,
    private readonly envois: PrismaEnvoisRepository,
    private readonly abonnements: PrismaAbonnementsRepository,
    private readonly contextes: PrismaContexteAppelReader,
    private readonly client: ClientPush,
  ) {}

  onApplicationBootstrap(): void {
    const { avertissements } = lireConfigPush();
    if (avertissements.length > 0) {
      this.logger.warn(
        `Notifications push désactivées : ${avertissements.join(' ; ')}.`,
      );
    }
    this.declencher();
  }

  onModuleDestroy(): void {
    this.arrete = true;
    clearTimeout(this.minuterie);
  }

  /** Retour immédiat ; sans effet si la fonction n'est pas configurée. */
  declencher(): void {
    if (this.arrete || estApiEnLectureSeule() || !lireConfigPush().vapid) {
      return;
    }
    if (this.enCours) {
      this.aRefaire = true;
      return;
    }
    void this.passer();
  }

  private async passer(): Promise<void> {
    this.enCours = true;
    let delai = REVEIL_MAX_MS;
    try {
      do {
        this.aRefaire = false;
        await this.traiterDus();
      } while (this.aRefaire && !this.arrete);
      delai = await this.delaiProchainReveil();
      this.echecsDeSuite = 0;
    } catch (err) {
      delai = Math.min(
        REVEIL_MAX_MS,
        REPRISE_APRES_ERREUR_MS * 2 ** this.echecsDeSuite,
      );
      this.echecsDeSuite++;
      this.logger.error(
        `Envoi des notifications interrompu : ${decrireErreur(err)}`,
      );
    } finally {
      this.enCours = false;
    }
    if (this.arrete) return;
    // Un appel est arrivé pendant le calcul du réveil : ne pas le faire attendre.
    if (this.aRefaire) delai = REVEIL_MIN_MS;
    clearTimeout(this.minuterie);
    this.minuterie = setTimeout(() => this.declencher(), delai);
    this.minuterie.unref();
  }

  private async traiterDus(): Promise<void> {
    if (!(await this.etat.actif())) return;
    const interrompus = await this.envois.abandonnerInterrompus(new Date());
    if (interrompus > 0) {
      this.logger.warn(
        `${interrompus} notification(s) interrompue(s) par un arrêt, abandonnée(s).`,
      );
    }
    // Lots préparés l'un après l'autre, pour ménager la base, mais envoyés en parallèle.
    const enVol = new Set<Promise<void>>();
    try {
      while (!this.arrete) {
        const actif = await this.etat.actif();
        if (!actif) break;
        const pret = await this.preparerLot();
        if (!pret) break;
        const envoi: Promise<void> = this.envoyerLot(pret, actif.vapid).finally(
          () => enVol.delete(envoi),
        );
        enVol.add(envoi);
        if (enVol.size >= LOTS_SIMULTANES) await Promise.race(enVol);
      }
    } finally {
      await Promise.all(enVol);
    }
  }

  /** null : plus rien à envoyer. En cas d'erreur, rien n'est parti : les envois sont rendus à la file. */
  private async preparerLot(): Promise<LotPret | null> {
    const jeton = randomUUID();
    const maintenant = new Date();
    try {
      const lot = await this.envois.reserver(
        jeton,
        maintenant,
        new Date(maintenant.getTime() + RESERVATION_MS),
        TAILLE_LOT,
      );
      if (lot.length === 0) return null;
      return { jeton, lot, contextes: await this.lireContextes(lot) };
    } catch (err) {
      await this.enDeuxEssais('Libération', () =>
        this.envois.liberer(jeton, new Date()),
      );
      throw err;
    }
  }

  /**
   * Ne lève jamais. À partir d'ici, un message a pu partir : les envois ne sont plus jamais rendus à
   * la file, même si leur résultat ne peut pas être enregistré.
   */
  private async envoyerLot(
    { jeton, lot, contextes }: LotPret,
    vapid: ClesVapid,
  ): Promise<void> {
    const morts: string[] = [];
    const conclusions = await Promise.all(
      lot.map(async (reserve) => {
        const { conclusion, abonnementMort } = await this.envoyer(
          reserve,
          contextes.get(cleAppel(reserve)) ?? null,
          vapid,
        ).catch(() => ({ ...echec('ERREUR_INTERNE'), abonnementMort: false }));
        if (abonnementMort) morts.push(reserve.envoi.empreinte);
        return { id: reserve.envoi.id, conclusion };
      }),
    );

    // Conclure d'abord : c'est ce qui empêche un doublon.
    const groupes = regrouper(conclusions);
    for (const { ids, conclusion } of groupes) {
      await this.enDeuxEssais('Enregistrement du résultat', () =>
        this.envois.conclure(jeton, ids, conclusion),
      );
    }
    await this.enDeuxEssais('Suppression des abonnements expirés', () =>
      this.abonnements.supprimer(morts),
    );
    this.logger.log(
      `Notifications : ${groupes.map((g) => `${g.ids.length} ${g.conclusion.statut} (${g.conclusion.code})`).join(', ')}.`,
    );
  }

  /** Un second essai suffit pour une coupure brève ou un interblocage. Ne lève jamais. */
  private async enDeuxEssais(
    quoi: string,
    action: () => Promise<void>,
  ): Promise<void> {
    try {
      await action();
    } catch {
      await pause(PAUSE_SECOND_ESSAI_MS);
      try {
        await action();
      } catch (err) {
        this.logger.error(`${quoi} impossible : ${decrireErreur(err)}`);
      }
    }
  }

  private async envoyer(
    { envoi, abonnement }: EnvoiReserve,
    contexte: ContexteAppel | null,
    vapid: ClesVapid,
  ): Promise<{ conclusion: Conclusion; abonnementMort?: boolean }> {
    const resteMs = finValidite(envoi.appelAt).getTime() - Date.now();
    if (resteMs <= 0) return echec(CODE_EXPIRE);
    if (!abonnement) return echec(CODE_DESABONNE);
    if (!contexte) {
      return { conclusion: { statut: 'ANNULE', code: 'APPEL_ANNULE' } };
    }
    // Revérifié avant l'envoi : l'adresse a été fournie par un visiteur.
    if (normaliserEndpoint(abonnement.endpoint) !== abonnement.endpoint) {
      return echec('ADRESSE_REFUSEE');
    }

    const reponse = await this.client.envoyer(
      vapid,
      abonnement,
      JSON.stringify(construireMessage(contexte, abonnement.langue)),
      Math.max(1, Math.floor(resteMs / 1000)),
    );
    const resultat = classerResultat(reponse);
    if (resultat.issue !== 'ENVOYE') {
      this.logger.warn(
        `Appareil ${envoi.empreinte.slice(0, 8)} : ${resultat.issue} (${resultat.code}).`,
      );
    }
    return {
      conclusion: conclusionDe(resultat, envoi.appelAt),
      abonnementMort: resultat.issue === 'ABONNEMENT_MORT',
    };
  }

  /**
   * Une seule lecture par appel, quel que soit le nombre d'appareils du lot. Les envois hors délai en
   * sont exclus : ils seront clos sans contexte, même si sa lecture échoue à chaque fois.
   */
  private async lireContextes(
    lot: EnvoiReserve[],
  ): Promise<Map<string, ContexteAppel | null>> {
    const parCle = new Map(
      lot
        .filter((r) => finValidite(r.envoi.appelAt).getTime() > Date.now())
        .map((r) => [cleAppel(r), r.envoi]),
    );
    return new Map(
      await Promise.all(
        [...parCle].map(
          async ([cle, envoi]) =>
            [cle, await this.contextes.lire(envoi)] as const,
        ),
      ),
    );
  }

  private async delaiProchainReveil(): Promise<number> {
    if (!(await this.etat.actif())) return REVEIL_MAX_MS;
    const echeance = await this.envois.prochaineEcheance();
    if (!echeance) return REVEIL_MAX_MS;
    return Math.min(
      REVEIL_MAX_MS,
      Math.max(REVEIL_MIN_MS, echeance.getTime() - Date.now()),
    );
  }
}

function echec(code: string): { conclusion: Conclusion } {
  return { conclusion: { statut: 'ECHEC', code } };
}

function cleAppel({ envoi }: EnvoiReserve): string {
  return `${envoi.type}|${envoi.editionId}|${envoi.activite}|${envoi.taEquipeId}`;
}

function conclusionDe(resultat: ResultatPush, appelAt: Date): Conclusion {
  const { code } = resultat;
  if (resultat.issue === 'ENVOYE') {
    return { statut: 'ENVOYE', code, envoyeAt: new Date() };
  }
  if (resultat.issue === 'REESSAYER') {
    const prochaineAt = prochaineTentative(
      appelAt,
      new Date(),
      resultat.attendreMs,
    );
    if (prochaineAt) return { statut: 'EN_ATTENTE', code, prochaineAt };
  }
  return { statut: 'ECHEC', code };
}

/** Une écriture par résultat et non par appareil. L'heure d'envoi du premier vaut pour le groupe. */
function regrouper(
  conclusions: { id: number; conclusion: Conclusion }[],
): { ids: number[]; conclusion: Conclusion }[] {
  const groupes = new Map<string, { ids: number[]; conclusion: Conclusion }>();
  for (const { id, conclusion } of conclusions) {
    const echeance =
      conclusion.statut === 'EN_ATTENTE' ? conclusion.prochaineAt.getTime() : 0;
    const cle = `${conclusion.statut}|${conclusion.code}|${echeance}`;
    const groupe = groupes.get(cle);
    if (groupe) groupe.ids.push(id);
    else groupes.set(cle, { ids: [id], conclusion });
  }
  return [...groupes.values()];
}
