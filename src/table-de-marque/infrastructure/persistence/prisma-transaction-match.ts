import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EnvoiWebhookService } from '@/evenements/application/envoi-webhook.service';
import { JournalEvenementsFactory } from '@/evenements/infrastructure/journal-evenements.factory';
import {
  ContexteMatch,
  TransactionMatch,
} from '../../domain/repositories/transaction-match';
import { PrismaMatchButRepository } from './prisma-match-but.repository';
import { PrismaMatchLiveRepository } from './prisma-match-live.repository';
import { PrismaMatchPenaliteRepository } from './prisma-match-penalite.repository';
import { TableDeMarquePrismaService } from './table-de-marque-prisma.service';

const OPTIONS_TX = { timeout: 10_000 };
/** Doublon ou interblocage : deux postes ont ouvert le même match au même instant. */
const CODES_CONCURRENCE = ['P2002', 'P2034'];

@Injectable()
export class PrismaTransactionMatch implements TransactionMatch {
  constructor(
    private readonly prisma: TableDeMarquePrismaService,
    private readonly journal: JournalEvenementsFactory,
    private readonly envoi: EnvoiWebhookService,
  ) {}

  async executer<T>(
    numMatch: number,
    travail: (ctx: ContexteMatch) => Promise<T>,
  ): Promise<T> {
    const resultat = await this.prisma
      .$transaction(async (tx) => {
        // Verrou en première instruction : les lectures suivantes voient l'état validé par
        // l'action précédente, et non un instantané antérieur à l'attente.
        await tx.$queryRaw`SELECT num_match FROM match_live WHERE num_match = ${numMatch} FOR UPDATE`;
        const matchLive = new PrismaMatchLiveRepository(tx);
        return travail({
          live: await matchLive.findByNumMatch(numMatch),
          matchLive,
          buts: new PrismaMatchButRepository(tx),
          penalites: new PrismaMatchPenaliteRepository(tx),
          journal: this.journal.sur(tx),
        });
      }, OPTIONS_TX)
      .catch((err: unknown) => {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          CODES_CONCURRENCE.includes(err.code)
        ) {
          throw new ConflictException(
            `Action simultanée sur le match ${numMatch} depuis un autre poste : recharge puis réessaie.`,
          );
        }
        throw err;
      });
    this.envoi.declencher();
    return resultat;
  }
}
