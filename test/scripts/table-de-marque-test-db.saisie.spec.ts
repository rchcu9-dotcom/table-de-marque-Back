import * as fs from 'fs';
import * as path from 'path';
import type { PrismaClient } from '@prisma/client';
import {
  assertAdditiveStatements,
  EXPECTED_SCHEMA,
  extractIdentifiers,
  splitSqlStatements,
} from '../../scripts/table-de-marque-test-db/lib';
import {
  EXPECTED_DUREE_SECONDES,
  EXPECTED_TYPES_PENALITE_EDITION_COLUMNS,
  SAISIE_MIGRATION,
  verifierMigrationSaisie,
} from '../../scripts/table-de-marque-test-db/apply-migration-saisie';
import {
  colonnesAjouteesParMigrationsUlterieures,
  verifySchema,
} from '../../scripts/table-de-marque-test-db/verify-schema';

// docs/specs/tdm-saisie-ergonomique-et-controles.md §3 — architecture A2 (migration additive).

const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', SAISIE_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');

describe('Migration saisie (match_penalites.duree_secondes + match_types_penalite_edition)', () => {
  const statements = splitSqlStatements(SQL);

  it('deux instructions, additives et idempotentes', () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(
      /^ALTER TABLE `match_penalites` ADD COLUMN IF NOT EXISTS `duree_secondes` INTEGER NULL$/,
    );
    expect(statements[1]).toMatch(/^CREATE TABLE IF NOT EXISTS `match_types_penalite_edition`/);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('aucun UPDATE, DELETE, DROP, MODIFY ni RENAME : duree_minutes est conservée', () => {
    // Hors commentaires et clauses de FK (ON DELETE CASCADE, ON UPDATE CASCADE…).
    const sansCommentaires = SQL.replace(/^--.*$/gm, '').replace(/\bON\s+(DELETE|UPDATE)\s+\w+/gi, '');
    expect(sansCommentaires).not.toMatch(/\b(UPDATE|DELETE|DROP|MODIFY|RENAME|TRUNCATE)\b/i);
  });

  it('identifiants extraits : nouvelle table et colonne ajoutée', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['match_types_penalite_edition']);
    expect(ids.columns.match_penalites).toEqual(['duree_secondes']);
    expect(ids.columns.match_types_penalite_edition).toEqual(
      EXPECTED_TYPES_PENALITE_EDITION_COLUMNS.map((c) => c.name),
    );
    expect(ids.modified).toEqual([]);
  });

  it('clé primaire (edition_id, type_penalite_code) et FK vers insc_editions et match_types_penalite', () => {
    expect(SQL).toMatch(/PRIMARY KEY \(`edition_id`, `type_penalite_code`\)/);
    expect(SQL).toMatch(/FOREIGN KEY \(`edition_id`\) REFERENCES `insc_editions`\(`id`\) ON DELETE CASCADE/);
    expect(SQL).toMatch(/FOREIGN KEY \(`type_penalite_code`\) REFERENCES `match_types_penalite`\(`code`\)/);
  });

  it('nullabilité conforme au SQL', () => {
    expect(EXPECTED_DUREE_SECONDES).toEqual({ name: 'duree_secondes', type: 'int', nullable: true });
    for (const col of EXPECTED_TYPES_PENALITE_EDITION_COLUMNS) {
      const ligne = statements[1].split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect(/NOT NULL/.test(ligne)).toBe(!col.nullable);
    }
  });

  it('schema.prisma : dureeSecondes Int? mappée, et modèle MatchTypePenaliteEdition sur la bonne table', () => {
    expect(SCHEMA).toMatch(/dureeSecondes\s+Int\?\s+@map\("duree_secondes"\)/);
    expect(SCHEMA).toMatch(/dureeMinutes\s+Int\s+@map\("duree_minutes"\)/);
    const modele = SCHEMA.slice(SCHEMA.indexOf('model MatchTypePenaliteEdition'));
    expect(modele).toMatch(/@@id\(\[editionId, typePenaliteCode\]\)/);
    expect(modele).toMatch(/@@map\("match_types_penalite_edition"\)/);
    for (const col of ['edition_id', 'type_penalite_code', 'duree_secondes', 'updated_at']) {
      expect(modele).toContain(`@map("${col}")`);
    }
  });

  it('EXPECTED_SCHEMA reste le miroir du 04/09 (duree_secondes n’y figure pas)', () => {
    expect(EXPECTED_SCHEMA.tables.match_penalites.columns.map((c) => c.name)).not.toContain('duree_secondes');
  });
});

describe('Liste blanche additive après la migration saisie', () => {
  it.each([
    'UPDATE `match_penalites` SET `duree_secondes` = `duree_minutes` * 60',
    'ALTER TABLE `match_penalites` ADD COLUMN IF NOT EXISTS `autre` INTEGER NULL',
    'ALTER TABLE `match_penalites` DROP COLUMN `duree_minutes`',
    'ALTER TABLE `match_penalites` MODIFY `duree_minutes` INTEGER NULL',
    'ALTER TABLE `insc_editions` ADD COLUMN IF NOT EXISTS `durees_penalite` JSON NULL',
    'ALTER TABLE `match_penalites` ADD COLUMN IF NOT EXISTS `duree_secondes` INTEGER NOT NULL',
    'DROP TABLE `match_types_penalite_edition`',
  ])('refuse : %s', (sql) => {
    expect(() => assertAdditiveStatements([sql])).toThrow(/hors périmètre additif/);
  });
});

describe('verify-schema : colonnes ajoutées par une migration postérieure', () => {
  it('match_penalites.duree_secondes est attendue ; match_live ne reçoit que les 3 colonnes de validation (feature 4)', () => {
    expect([...colonnesAjouteesParMigrationsUlterieures('match_penalites')]).toContain('duree_secondes');
    expect([...colonnesAjouteesParMigrationsUlterieures('match_live')].sort()).toEqual([
      'vainqueur_tab_equipe_id',
      'valide_at',
      'valide_par_initiales',
    ]);
  });

  it('une table créée par une migration postérieure n’entre pas dans le calcul', () => {
    expect(colonnesAjouteesParMigrationsUlterieures('match_types_penalite_edition').size).toBe(0);
  });

  function fausseBase(extras: { name: string; type: string; nullable: boolean }[]): PrismaClient {
    const tables = new Map<string, { name: string; type: string; nullable: boolean }[]>();
    const pks = new Map<string, string[]>();
    const fks: { table: string; column: string; refTable: string; refColumn: string }[] = [];
    for (const [name, def] of Object.entries(EXPECTED_SCHEMA.tables)) {
      tables.set(name, def.columns.map((c) => ({ ...c })));
      pks.set(name, [...def.primaryKey]);
      for (const fk of def.foreignKeys) fks.push({ table: name, ...fk });
    }
    tables.get('match_penalites')!.push(...extras);
    const ta = EXPECTED_SCHEMA.taEquipesColumn;
    tables.set('ta_equipes', [{ name: ta.name, type: ta.type, nullable: ta.nullable }]);
    const q = async (sql: string, ...params: unknown[]) => {
      const t = params[0] as string;
      if (sql.includes('FROM information_schema.tables')) return [{ n: tables.has(t) ? 1 : 0 }];
      if (sql.includes('FROM information_schema.columns'))
        return (tables.get(t) ?? []).map((c) => ({
          column_name: c.name,
          data_type: c.type.toUpperCase(),
          is_nullable: c.nullable ? 'YES' : 'NO',
        }));
      if (sql.includes("CONSTRAINT_NAME = 'PRIMARY'")) return (pks.get(t) ?? []).map((c) => ({ column_name: c }));
      if (sql.includes('REFERENCED_TABLE_NAME IS NOT NULL'))
        return fks.filter((f) => f.table === t).map((f) => ({ column_name: f.column, ref_table: f.refTable, ref_column: f.refColumn }));
      if (sql.includes('FROM `match_types_penalite`'))
        return EXPECTED_SCHEMA.seed.map((s) => ({ code: s.code, duree: s.dureeMinutesDefaut }));
      throw new Error(sql);
    };
    return { $queryRawUnsafe: q } as unknown as PrismaClient;
  }

  it('base migrée (duree_secondes présente) : parité OK', async () => {
    const report = await verifySchema(fausseBase([{ name: 'duree_secondes', type: 'int', nullable: true }]));
    expect(report.checks.filter((c) => !c.ok).map((c) => c.label)).toEqual([]);
  });

  it('une autre colonne parasite reste signalée « inattendue »', async () => {
    const report = await verifySchema(
      fausseBase([
        { name: 'duree_secondes', type: 'int', nullable: true },
        { name: 'parasite', type: 'int', nullable: true },
      ]),
    );
    const ko = report.checks.find((c) => c.label === 'match_penalites : aucune colonne inattendue');
    expect(ko?.ok).toBe(false);
    expect(ko?.detail).toBe('parasite');
  });
});

describe('verifierMigrationSaisie (après application)', () => {
  type Col = { column_name: string; data_type: string; is_nullable: string; column_key: string };
  const conforme: Record<string, Col[]> = {
    match_penalites: [{ column_name: 'duree_secondes', data_type: 'int', is_nullable: 'YES', column_key: '' }],
    match_types_penalite_edition: [
      { column_name: 'edition_id', data_type: 'int', is_nullable: 'NO', column_key: 'PRI' },
      { column_name: 'type_penalite_code', data_type: 'varchar', is_nullable: 'NO', column_key: 'PRI' },
      { column_name: 'duree_secondes', data_type: 'int', is_nullable: 'NO', column_key: '' },
      { column_name: 'updated_at', data_type: 'datetime', is_nullable: 'NO', column_key: '' },
    ],
  };
  const base = (tables: Record<string, Col[]>) =>
    ({ $queryRawUnsafe: async (_sql: string, table: string) => tables[table] ?? [] }) as unknown as PrismaClient;

  it('aucune anomalie sur une base conforme', async () => {
    await expect(verifierMigrationSaisie(base(conforme))).resolves.toEqual([]);
  });

  it('signale une colonne absente, une nullabilité fausse et une table absente', async () => {
    expect(await verifierMigrationSaisie(base({ match_penalites: [] }))).toEqual([
      'match_penalites : colonne manquante duree_secondes',
      'table match_types_penalite_edition absente',
    ]);
    const nullFaux = {
      ...conforme,
      match_penalites: [{ ...conforme.match_penalites[0], is_nullable: 'NO' }],
    };
    expect(await verifierMigrationSaisie(base(nullFaux))).toEqual([
      'match_penalites.duree_secondes : nullable=NO (attendu YES)',
    ]);
  });

  it('signale un type faux, une colonne inattendue et une clé primaire incomplète', async () => {
    const t = conforme.match_types_penalite_edition;
    const anomalies = await verifierMigrationSaisie(
      base({
        ...conforme,
        match_types_penalite_edition: [
          { ...t[0] },
          { ...t[1], column_key: '' },
          { ...t[2], data_type: 'varchar' },
          t[3],
          { column_name: 'parasite', data_type: 'int', is_nullable: 'YES', column_key: '' },
        ],
      }),
    );
    expect(anomalies).toEqual([
      'match_types_penalite_edition.duree_secondes : type varchar (attendu int)',
      'match_types_penalite_edition : colonne inattendue parasite',
      'match_types_penalite_edition : clé primaire edition_id (attendu edition_id, type_penalite_code)',
    ]);
  });
});
