import { PrismaPlanningMatchWriter } from './prisma-planning-match-writer.repository';

// Spec tdm-validation-resultat-et-impact, track A5 : écriture / effacement du résultat et
// dé-résolution d'une place dans TA_MATCHS (seule porte TA_MATCHS, D11), dans la transaction
// fournie (tx) ou, à défaut, sur le client du dépôt.

function makeClients() {
  const prisma = { $executeRaw: jest.fn().mockResolvedValue(1) };
  const tx = { $executeRaw: jest.fn().mockResolvedValue(1) };
  return { prisma, tx, writer: new PrismaPlanningMatchWriter(prisma as any) };
}

const sql = (call: unknown[]) => (call[0] as TemplateStringsArray).join('?');

describe('PrismaPlanningMatchWriter — résultat (validation / réouverture)', () => {
  describe('ecrireResultat', () => {
    it("SCORE1, SCORE2, ECART = |s1 - s2| (chaîne) et ETAT = 'x', dans la transaction fournie", async () => {
      const { prisma, tx, writer } = makeClients();

      await writer.ecrireResultat(29, 1, 4, tx as any);

      expect(prisma.$executeRaw).not.toHaveBeenCalled();
      const call = tx.$executeRaw.mock.calls[0];
      expect(sql(call)).toMatch(/UPDATE TA_MATCHS SET SCORE1 = \?, SCORE2 = \?, ECART = \?, ETAT = 'x'\s+WHERE NUM_MATCH = \?/);
      expect(call.slice(1)).toEqual([1, 4, '3', 29]);
    });

    it('sans tx : client du dépôt', async () => {
      const { prisma, writer } = makeClients();
      await writer.ecrireResultat(29, 2, 2);
      expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual([2, 2, '0', 29]);
    });
  });

  describe('effacerResultat', () => {
    it("remet les valeurs d'un match planifié (scores NULL, ECART '', ETAT '')", async () => {
      const { tx, writer } = makeClients();

      await writer.effacerResultat(29, tx as any);

      const call = tx.$executeRaw.mock.calls[0];
      expect(sql(call)).toMatch(/SET SCORE1 = NULL, SCORE2 = NULL, ECART = '', ETAT = ''\s+WHERE NUM_MATCH = \?/);
      expect(call.slice(1)).toEqual([29]);
    });
  });

  describe('annulerSlot', () => {
    it.each([
      [1, /SET EQUIPE_ID1 = NULL, EQUIPE1 = \?/],
      [2, /SET EQUIPE_ID2 = NULL, EQUIPE2 = \?/],
    ] as const)('côté %s : équipe retirée, libellé du placeholder remis', async (cote, attendu) => {
      const { tx, writer } = makeClients();

      await writer.annulerSlot(31, cote, '1er Poule A', tx as any);

      const call = tx.$executeRaw.mock.calls[0];
      expect(sql(call)).toMatch(attendu);
      expect(call.slice(1)).toEqual(['1er Poule A', 31]);
    });

    it('sans tx : client du dépôt', async () => {
      const { prisma, writer } = makeClients();
      await writer.annulerSlot(31, 1, '1er Poule A');
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    });
  });
});
