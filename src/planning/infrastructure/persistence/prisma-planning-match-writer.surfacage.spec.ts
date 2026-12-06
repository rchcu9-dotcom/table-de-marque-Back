/**
 * PrismaPlanningMatchWriter — lignes SURFACAGE (spec planning-ordonnancement-
 * patinoire-et-surfacage, O11, convention 2026 de TA_MATCHS).
 */
import { PrismaPlanningMatchWriter } from './prisma-planning-match-writer.repository';
import { makeMatchGenere } from '../../application/services/__fixtures__/planning.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';

function makePrisma() {
  const tx = {
    $executeRaw: jest.fn().mockResolvedValue(1),
    planningMatchSlot: {
      upsert: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    planningMatchGroupe: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    formatGroupe: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const prisma = {
    $transaction: jest.fn(async (cb: (t: typeof tx) => Promise<void>) => cb(tx)),
  };
  return { prisma, tx, writer: new PrismaPlanningMatchWriter(prisma as any) };
}

/** SQL d'un appel `$executeRaw` (template taggé) et ses valeurs interpolées. */
const sqlDe = (call: unknown[]) => ({
  sql: (call[0] as string[]).join('?').replace(/\s+/g, ' '),
  valeurs: call.slice(1),
});

const DEBUT = new Date('2027-05-29T08:48:00.000Z');
const surfacage = new SurfacageGenere(5, 1, 1, DEBUT, 20, 'BLOC');
const equipes = new Map([
  ['real:1', 1],
  ['real:2', 2],
]);

describe('PrismaPlanningMatchWriter — surfaçages (O11)', () => {
  it('écrit la ligne SURFACAGE (MATCH_CASE -1, EQUIPE1 SURFACAGE, SURFACAGE 1) dans la même transaction que les matchs', async () => {
    const { prisma, tx, writer } = makePrisma();
    const count = await writer.ecrireMatchs([makeMatchGenere({ numMatch: 4 })], equipes, 2, [surfacage]);

    expect(count).toBe(1); // surfaçages exclus du compte de matchs
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    const { sql, valeurs } = sqlDe(tx.$executeRaw.mock.calls[1]);
    expect(sql).toContain("(?, -1, 'SURFACAGE', '', NULL, NULL, NULL, NULL, '', ?, 1, '', 0)");
    // DATEHEURE naïf en heure de Paris : 08:48Z = 10:48 Paris (UTC+2).
    expect(valeurs).toEqual([5, '2027-05-29 10:48:00']);
    expect(sql).toContain('SURFACAGE = VALUES(SURFACAGE)');
    expect(sql).toContain('EQUIPE_ID1 = VALUES(EQUIPE_ID1)');
  });

  it('aucun slot de placeholder créé pour un surfaçage ; slots d’un ancien match au même numéro supprimés', async () => {
    const { tx, writer } = makePrisma();
    await writer.ecrireMatchs([], equipes, 2, [surfacage]);
    expect(tx.planningMatchSlot.upsert).not.toHaveBeenCalled();
    expect(tx.planningMatchSlot.deleteMany).toHaveBeenCalledWith({ where: { numMatch: 5 } });
  });

  it('upsert des matchs : SURFACAGE remis à jour (un ancien surfaçage redevenu match réapparaît)', async () => {
    const { tx, writer } = makePrisma();
    await writer.ecrireMatchs([makeMatchGenere({ numMatch: 5 })], equipes, 2);
    const { sql } = sqlDe(tx.$executeRaw.mock.calls[0]);
    expect(sql).toMatch(/ON DUPLICATE KEY UPDATE .*SURFACAGE = VALUES\(SURFACAGE\)/);
    expect(sql).toContain(", 0, '', 0)"); // SURFACAGE = 0 pour un match
  });

  it('sans surfaçages (ancien moteur, appel historique) : seules les lignes de match', async () => {
    const { tx, writer } = makePrisma();
    await writer.ecrireMatchs([makeMatchGenere({ numMatch: 1 })], equipes, 2);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.planningMatchSlot.deleteMany).not.toHaveBeenCalled();
  });

  it('une erreur d’écriture d’un surfaçage fait échouer toute la transaction', async () => {
    const { tx, writer } = makePrisma();
    tx.$executeRaw.mockResolvedValueOnce(1).mockRejectedValueOnce(new Error('MySQL'));
    await expect(
      writer.ecrireMatchs([makeMatchGenere({ numMatch: 4 })], equipes, 2, [surfacage]),
    ).rejects.toThrow('MySQL');
  });
});
