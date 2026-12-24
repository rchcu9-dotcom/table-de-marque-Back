import { ConflictException } from '@nestjs/common';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { ResultatTransactionRepository } from './resultat-transaction.repository';

// Spec tdm-validation-resultat-et-impact, track A4.6 / ADR-007 : une seule transaction Prisma,
// garde sur l'état courant (double action depuis deux postes), scores relus dans la transaction.

const slot = (id: number, numMatch: number, cote: 1 | 2) =>
  new PlanningMatchSlot(id, 2027, numMatch, cote, 'ref', `lib${id}`, null, 'A', 1, true, 1, 'Rennes', null, false);

function make(o: { count?: number; live?: Record<string, unknown> | null } = {}) {
  const tx = {
    matchLive: {
      updateMany: jest.fn().mockResolvedValue({ count: o.count ?? 1 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({ score1Cache: 4, score2Cache: 2 }),
      findUnique: jest.fn().mockResolvedValue(o.live === undefined ? { score1Cache: 4, score2Cache: 2, vainqueurTabEquipeId: 7 } : o.live),
    },
    matchLiveAudit: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<void>) => cb(tx)),
    matchLiveAudit: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const matchWriter = {
    ecrireResultat: jest.fn().mockResolvedValue(undefined),
    effacerResultat: jest.fn().mockResolvedValue(undefined),
    annulerSlot: jest.fn().mockResolvedValue(undefined),
  };
  const slotRepo = { marquerNonResolu: jest.fn().mockResolvedValue(undefined) };
  const enregistrer = jest.fn().mockResolvedValue(undefined);
  const journal = { sur: jest.fn(() => ({ enregistrer })) };
  const envoi = { declencher: jest.fn() };
  const repo = new ResultatTransactionRepository(prisma as any, matchWriter as any, slotRepo as any, journal as any, envoi as any);
  return { repo, prisma, tx, matchWriter, slotRepo, journal, enregistrer, envoi };
}

describe('ResultatTransactionRepository', () => {
  describe('valider', () => {
    const cmd = { numMatch: 29, initiales: 'JD', vainqueurTabEquipeId: null, utilisateurId: 11 };

    it('TERMINE → VALIDE, audit VALIDER et TA_MATCHS avec les scores du journal, dans la même transaction', async () => {
      const { repo, prisma, tx, matchWriter } = make();

      await repo.valider(cmd);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(tx.matchLive.updateMany).toHaveBeenCalledWith({
        where: { numMatch: 29, etat: 'TERMINE' },
        data: { etat: 'VALIDE', valideParInitiales: 'JD', valideAt: expect.any(Date), vainqueurTabEquipeId: null },
      });
      expect(tx.matchLiveAudit.create).toHaveBeenCalledWith({
        data: { numMatch: 29, action: 'VALIDER', utilisateurId: 11, initiales: 'JD', score1: 4, score2: 2, vainqueurTabEquipeId: null },
      });
      expect(matchWriter.ecrireResultat).toHaveBeenCalledWith(29, 4, 2, tx);
    });

    it("aucune ligne TERMINE touchée (validation concurrente) : 409, ni audit ni TA_MATCHS", async () => {
      const { repo, tx, matchWriter } = make({ count: 0 });

      await expect(repo.valider(cmd)).rejects.toBeInstanceOf(ConflictException);
      expect(tx.matchLiveAudit.create).not.toHaveBeenCalled();
      expect(matchWriter.ecrireResultat).not.toHaveBeenCalled();
    });

    it("une erreur d'écriture TA_MATCHS remonte (rollback par Prisma)", async () => {
      const { repo, matchWriter } = make();
      matchWriter.ecrireResultat.mockRejectedValue(new Error('panne'));
      await expect(repo.valider(cmd)).rejects.toThrow('panne');
    });
  });

  describe('rouvrir', () => {
    const cmd = { numMatch: 29, motif: 'Erreur', utilisateurId: 12, slots: [slot(1, 31, 1), slot(2, 32, 2)] };

    it('VALIDE → TERMINE (validation effacée), audit ROUVRIR avec le score validé, résultat effacé, places annulées', async () => {
      const { repo, tx, matchWriter, slotRepo } = make();

      await repo.rouvrir(cmd);

      expect(tx.matchLive.updateMany).toHaveBeenCalledWith({
        where: { numMatch: 29, etat: 'VALIDE' },
        data: { etat: 'TERMINE', valideParInitiales: null, valideAt: null, vainqueurTabEquipeId: null },
      });
      expect(tx.matchLiveAudit.create).toHaveBeenCalledWith({
        data: { numMatch: 29, action: 'ROUVRIR', utilisateurId: 12, motif: 'Erreur', score1: 4, score2: 2, vainqueurTabEquipeId: 7 },
      });
      expect(matchWriter.effacerResultat).toHaveBeenCalledWith(29, tx);
      expect(matchWriter.annulerSlot.mock.calls).toEqual([
        [31, 1, 'lib1', tx],
        [32, 2, 'lib2', tx],
      ]);
      expect(slotRepo.marquerNonResolu.mock.calls).toEqual([[1, tx], [2, tx]]);
    });

    it.each([
      ['aucune ligne VALIDE touchée', { count: 0 }],
      ['match_live introuvable', { live: null }],
    ])('%s : 409, rien d’autre écrit', async (_c, o) => {
      const { repo, tx, matchWriter, slotRepo } = make(o);

      await expect(repo.rouvrir(cmd)).rejects.toBeInstanceOf(ConflictException);
      expect(tx.matchLiveAudit.create).not.toHaveBeenCalled();
      expect(matchWriter.effacerResultat).not.toHaveBeenCalled();
      expect(slotRepo.marquerNonResolu).not.toHaveBeenCalled();
    });
  });

  describe('journal des événements (ADR-009)', () => {
    const valider = { numMatch: 29, initiales: 'JD', vainqueurTabEquipeId: 7, utilisateurId: 11 };
    const rouvrir = { numMatch: 29, motif: 'Erreur', utilisateurId: 12, slots: [slot(1, 31, 1)] };
    type Contexte = ReturnType<typeof make>;
    const cas: [string, (r: ResultatTransactionRepository) => Promise<void>, (c: Contexte) => jest.Mock][] = [
      ['RESULTAT_VALIDE', (r) => r.valider(valider), (c) => c.matchWriter.ecrireResultat],
      ['RESULTAT_ROUVERT', (r) => r.rouvrir(rouvrir), (c) => c.slotRepo.marquerNonResolu],
    ];

    it.each(cas)('%s : un événement sans initiales ni motif, en dernière écriture, puis envoi', async (type, agir, derniere) => {
      const c = make();
      await agir(c.repo);

      expect(c.journal.sur).toHaveBeenCalledWith(c.tx);
      expect(c.enregistrer.mock.calls).toEqual([
        [{ type, numMatch: 29, survenuAt: expect.any(Date), tempsJeuSecondes: null, score: { equipe1: 4, equipe2: 2 } }],
      ]);
      const ordre = c.enregistrer.mock.invocationCallOrder[0];
      expect(derniere(c).mock.invocationCallOrder[0]).toBeLessThan(ordre);
      expect(c.envoi.declencher.mock.invocationCallOrder[0]).toBeGreaterThan(ordre);
    });

    it.each(cas)('%s refusé (409) : ni événement ni envoi', async (_type, agir) => {
      const c = make({ count: 0 });
      await expect(agir(c.repo)).rejects.toBeInstanceOf(ConflictException);
      expect(c.enregistrer).not.toHaveBeenCalled();
      expect(c.envoi.declencher).not.toHaveBeenCalled();
    });

    it.each(cas)('%s : journal en panne, l’erreur remonte (rollback) et rien n’est envoyé', async (_type, agir) => {
      const c = make();
      c.enregistrer.mockRejectedValue(new Error('panne'));
      await expect(agir(c.repo)).rejects.toThrow('panne');
      expect(c.envoi.declencher).not.toHaveBeenCalled();
    });
  });

  describe('audit', () => {
    it('5 dernières entrées, plus récentes d’abord, sans l’utilisateur', async () => {
      const { repo, prisma } = make();
      const d = new Date();
      prisma.matchLiveAudit.findMany.mockResolvedValue([
        { id: 2, numMatch: 29, action: 'ROUVRIR', utilisateurId: 12, initiales: null, motif: 'Erreur', score1: 3, score2: 1, vainqueurTabEquipeId: null, createdAt: d },
      ]);

      const audit = await repo.audit(29);

      expect(prisma.matchLiveAudit.findMany).toHaveBeenCalledWith({
        where: { numMatch: 29 },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 5,
      });
      expect(audit).toEqual([
        { action: 'ROUVRIR', initiales: null, motif: 'Erreur', score1: 3, score2: 1, vainqueurTabEquipeId: null, createdAt: d },
      ]);
    });
  });
});
