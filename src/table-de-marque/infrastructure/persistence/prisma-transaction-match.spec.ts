import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { makeMatchLive } from '../../application/use-cases/__fixtures__/match-live.fixtures';
import { PrismaTransactionMatch } from './prisma-transaction-match';

// Le verrou et l'annulation réels sont prouvés sur MariaDB par
// scripts/table-de-marque-test-db/smoke-evenements.ts ; ici, l'ordre et la gestion d'erreur.
function make() {
  const ordre: string[] = [];
  const tx = {
    $queryRaw: jest.fn((sql: TemplateStringsArray, ..._v: unknown[]) => {
      ordre.push(sql.join('?'));
      return Promise.resolve([]);
    }),
    matchLive: {
      findUnique: jest.fn(() => {
        ordre.push('relecture');
        return Promise.resolve(makeMatchLive({ numMatch: 29 }));
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => {
      const r = await fn(tx);
      ordre.push('commit');
      return r;
    }),
  };
  const journal = { sur: jest.fn(() => ({ enregistrer: jest.fn() })) };
  const envoi = { declencher: jest.fn(() => ordre.push('envoi')) };
  const transaction = new PrismaTransactionMatch(
    prisma as any,
    journal as any,
    envoi as any,
  );
  return { transaction, tx, prisma, journal, envoi, ordre };
}
const erreurPrisma = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: '6' });

describe('PrismaTransactionMatch', () => {
  it('verrou, relecture, travail, commit, puis envoi au webhook', async () => {
    const { transaction, ordre, tx, journal } = make();
    const r = await transaction.executer(29, (ctx) => {
      ordre.push('travail');
      return Promise.resolve(ctx.live?.numMatch);
    });

    expect(r).toBe(29);
    expect(ordre).toEqual([
      expect.stringMatching(/FROM match_live WHERE num_match = \? FOR UPDATE/),
      'relecture',
      'travail',
      'commit',
      'envoi',
    ]);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe(29);
    expect(journal.sur).toHaveBeenCalledWith(tx);
  });

  it('travail refusé : l’erreur remonte telle quelle, aucun envoi', async () => {
    const { transaction, envoi } = make();
    const refus = new Error('refus');
    await expect(
      transaction.executer(29, () => Promise.reject(refus)),
    ).rejects.toBe(refus);
    expect(envoi.declencher).not.toHaveBeenCalled();
  });

  it.each(['P2002', 'P2034'])('%s (deux postes) : 409', async (code) => {
    const { transaction, prisma } = make();
    prisma.$transaction.mockRejectedValue(erreurPrisma(code));
    await expect(
      transaction.executer(29, () => Promise.resolve()),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('autre erreur de base : non maquillée en conflit', async () => {
    const { transaction, prisma } = make();
    const panne = erreurPrisma('P2021');
    prisma.$transaction.mockRejectedValue(panne);
    await expect(
      transaction.executer(29, () => Promise.resolve()),
    ).rejects.toBe(panne);
  });
});
