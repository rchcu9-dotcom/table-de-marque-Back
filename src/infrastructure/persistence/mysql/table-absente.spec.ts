import { Logger } from '@nestjs/common';
import { estTableAbsente, lireSiTablePresente } from './table-absente';

const TABLE = 'planning_match_groupes';

describe('estTableAbsente', () => {
  it('Prisma P2021 citant la table', () => {
    expect(
      estTableAbsente(
        { code: 'P2021', message: 'The table `planning_match_groupes` does not exist' },
        TABLE,
      ),
    ).toBe(true);
  });

  it('SQL brut P2010 / MySQL 1146', () => {
    expect(
      estTableAbsente(
        {
          code: 'P2010',
          message: "Raw query failed. Code: `1146`. Message: `Table 'db.planning_match_groupes' doesn't exist`",
        },
        TABLE,
      ),
    ).toBe(true);
  });

  it('table citée dans meta seulement', () => {
    expect(
      estTableAbsente({ code: 'P2021', message: 'absent', meta: { table: TABLE } }, TABLE),
    ).toBe(true);
  });

  it("une autre table absente n'est pas concernée", () => {
    expect(
      estTableAbsente({ code: 'P2021', message: 'The table `autre` does not exist' }, TABLE),
    ).toBe(false);
  });

  it('autre erreur citant la table', () => {
    expect(
      estTableAbsente({ code: 'P2002', message: `Unique constraint on ${TABLE}` }, TABLE),
    ).toBe(false);
  });

  it.each([null, undefined, 'texte', 42])('valeur non objet %p', (v) => {
    expect(estTableAbsente(v, TABLE)).toBe(false);
  });
});

describe('lireSiTablePresente', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('renvoie la lecture quand elle réussit', async () => {
    await expect(lireSiTablePresente(TABLE, async () => [1], [])).resolves.toEqual([1]);
  });

  it('table absente ⇒ repli, avertissement une seule fois par table', async () => {
    const table = 'table_test_avertissement';
    const absente = async () => {
      throw { code: 'P2021', message: `The table \`${table}\` does not exist` };
    };
    await expect(lireSiTablePresente(table, absente, 'repli')).resolves.toBe('repli');
    await expect(lireSiTablePresente(table, absente, 'repli')).resolves.toBe('repli');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('autre erreur ⇒ propagée', async () => {
    await expect(
      lireSiTablePresente(
        TABLE,
        async () => {
          throw new Error('connexion perdue');
        },
        [],
      ),
    ).rejects.toThrow('connexion perdue');
  });
});
