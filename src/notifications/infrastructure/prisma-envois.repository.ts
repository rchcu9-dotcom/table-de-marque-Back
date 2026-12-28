import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { CODES_JAMAIS_LIVRE, REFUS_HTTP } from '../domain/resultat-push';
import type {
  AbonnementPush,
  Appel,
  EnvoiPush,
  Langue,
  StatutEnvoiPush,
  TypeAppel,
} from '../domain/types';

export type EnvoiReserve = {
  envoi: EnvoiPush;
  /** null : l'appareil s'est désabonné depuis l'appel. */
  abonnement: AbonnementPush | null;
};

export type Conclusion =
  | { statut: 'ENVOYE'; code: string; envoyeAt: Date }
  | { statut: 'EN_ATTENTE'; code: string; prochaineAt: Date }
  | { statut: 'ANNULE' | 'ECHEC'; code: string };

const EN_ATTENTE: StatutEnvoiPush = 'EN_ATTENTE';
const EN_COURS: StatutEnvoiPush = 'EN_COURS';
const CODE_MAX = 20;

/** Ligne existante qu'un rappel relance : on est sûr que l'appareil n'a rien reçu. */
const RELANCABLE = Prisma.sql`(
  push_envois.statut IN ('ANNULE', 'EN_ATTENTE')
  OR (push_envois.statut = 'ECHEC' AND (
    push_envois.dernier_code IN (${Prisma.join([...CODES_JAMAIS_LIVRE])})
    OR push_envois.dernier_code REGEXP ${REFUS_HTTP}
  ))
)`;

@Injectable()
export class PrismaEnvoisRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Un envoi par appareil abonné à l'équipe, en une seule requête : la clé unique règle le
   * double clic, les deux postes et les deux instances. Un rappel après annulation relance les
   * lignes jamais livrées (RELANCABLE), les autres restent telles quelles. MariaDB évalue les
   * affectations dans l'ordre : `statut` est modifié en DERNIER et `dernier_code` ne l'est pas, pour
   * que la condition donne le même résultat à chaque ligne.
   */
  async creer(editionId: number, appel: Appel): Promise<void> {
    const { type, activite, taEquipeId, appelAt } = appel;
    await this.prisma.$executeRaw`
      INSERT INTO push_envois
        (empreinte, edition_id, ta_equipe_id, type, activite, appel_at, statut, tentatives, prochaine_at)
      SELECT a.empreinte, a.edition_id, a.ta_equipe_id, ${type}, ${activite}, ${appelAt}, 'EN_ATTENTE', 0, ${appelAt}
        FROM push_abonnements a
       WHERE a.edition_id = ${editionId} AND a.ta_equipe_id = ${taEquipeId}
      ON DUPLICATE KEY UPDATE
        appel_at     = IF(${RELANCABLE}, VALUES(appel_at), push_envois.appel_at),
        tentatives   = IF(${RELANCABLE}, 0, push_envois.tentatives),
        prochaine_at = IF(${RELANCABLE}, VALUES(prochaine_at), push_envois.prochaine_at),
        statut       = IF(${RELANCABLE}, 'EN_ATTENTE', push_envois.statut)
    `;
  }

  /** Envois restés en cours après un arrêt brutal : résultat inconnu, on n'insiste pas. */
  async abandonnerInterrompus(maintenant: Date): Promise<number> {
    const { count } = await this.prisma.pushEnvoi.updateMany({
      where: { statut: EN_COURS, prochaineAt: { lt: maintenant } },
      data: {
        statut: 'ECHEC',
        dernierCode: 'INTERROMPU',
        prochaineAt: null,
        reservePar: null,
      },
    });
    return count;
  }

  /** Réserve les envois dus et les renvoie. Deux instances n'obtiennent jamais les mêmes. */
  async reserver(
    jeton: string,
    maintenant: Date,
    jusqua: Date,
    limite: number,
  ): Promise<EnvoiReserve[]> {
    const nb = await this.prisma.$executeRaw`
      UPDATE push_envois
         SET statut = 'EN_COURS', reserve_par = ${jeton}, prochaine_at = ${jusqua},
             tentatives = tentatives + 1
       WHERE statut = 'EN_ATTENTE' AND prochaine_at <= ${maintenant}
       ORDER BY tentatives, id
       LIMIT ${limite}
    `;
    if (nb === 0) return [];
    const lignes = await this.prisma.pushEnvoi.findMany({
      where: { reservePar: jeton, statut: EN_COURS },
    });
    const abonnements = await this.prisma.pushAbonnement.findMany({
      where: { empreinte: { in: lignes.map((l) => l.empreinte) } },
    });
    const parEmpreinte = new Map(abonnements.map((a) => [a.empreinte, a]));
    return lignes.map((l) => {
      const a = parEmpreinte.get(l.empreinte);
      return {
        envoi: { ...l, type: l.type as TypeAppel },
        // Appareil passé à une autre équipe entre-temps : plus concerné par cet appel.
        abonnement:
          a && a.taEquipeId === l.taEquipeId && a.editionId === l.editionId
            ? { ...a, langue: a.langue as Langue }
            : null,
      };
    });
  }

  /** Rend des envois réservés mais PAS partis. Ne jamais l'appeler une fois l'envoi commencé. */
  async liberer(jeton: string, maintenant: Date): Promise<void> {
    await this.prisma.pushEnvoi.updateMany({
      where: { reservePar: jeton, statut: EN_COURS },
      data: {
        statut: EN_ATTENTE,
        prochaineAt: maintenant,
        reservePar: null,
        tentatives: { decrement: 1 },
      },
    });
  }

  /** Sans effet sur une ligne qui n'est plus réservée par ce jeton. */
  async conclure(
    jeton: string,
    ids: number[],
    conclusion: Conclusion,
  ): Promise<void> {
    await this.prisma.pushEnvoi.updateMany({
      where: { id: { in: ids }, reservePar: jeton, statut: EN_COURS },
      data: {
        statut: conclusion.statut,
        dernierCode: conclusion.code.slice(0, CODE_MAX),
        reservePar: null,
        prochaineAt:
          conclusion.statut === 'EN_ATTENTE' ? conclusion.prochaineAt : null,
        envoyeAt: conclusion.statut === 'ENVOYE' ? conclusion.envoyeAt : null,
      },
    });
  }

  async prochaineEcheance(): Promise<Date | null> {
    const ligne = await this.prisma.pushEnvoi.findFirst({
      where: { statut: EN_ATTENTE },
      orderBy: { prochaineAt: 'asc' },
      select: { prochaineAt: true },
    });
    return ligne?.prochaineAt ?? null;
  }

  async supprimerVestiaire(editionId: number): Promise<void> {
    const type: TypeAppel = 'VESTIAIRE';
    await this.prisma.pushEnvoi.deleteMany({ where: { editionId, type } });
  }

  /** editionAGarder null : supprime tout. */
  async purger(editionAGarder: number | null): Promise<number> {
    const { count } = await this.prisma.pushEnvoi.deleteMany({
      where:
        editionAGarder === null ? {} : { editionId: { not: editionAGarder } },
    });
    return count;
  }
}
