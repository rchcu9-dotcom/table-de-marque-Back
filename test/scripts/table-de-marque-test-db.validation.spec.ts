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
  EXPECTED_AUDIT_COLUMNS,
  EXPECTED_ETAT_ENUM,
  EXPECTED_MATCH_LIVE_VALIDATION_COLUMNS,
  VALIDATION_MIGRATION,
  verifierMigrationValidation,
} from '../../scripts/table-de-marque-test-db/apply-migration-validation';

// docs/specs/tdm-validation-resultat-et-impact.md §3 — architecture A2, ADR-007.

const SQL = fs.readFileSync(
  path.resolve(__dirname, '../../prisma/migrations', VALIDATION_MIGRATION, 'migration.sql'),
  'utf8',
);
const SCHEMA = fs.readFileSync(path.resolve(__dirname, '../../prisma/schema.prisma'), 'utf8');

const MODIFY_ETAT =
  "ALTER TABLE `match_live` MODIFY COLUMN `etat` ENUM('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE') NOT NULL DEFAULT 'PLANIFIE'";

describe('Migration validation du résultat (ENUM VALIDE, 3 colonnes match_live, match_live_audit)', () => {
  const statements = splitSqlStatements(SQL);

  it('cinq instructions, toutes dans la liste blanche', () => {
    expect(statements).toHaveLength(5);
    expect(statements[0]).toBe(MODIFY_ETAT);
    expect(statements[1]).toMatch(/ADD COLUMN IF NOT EXISTS `valide_par_initiales` VARCHAR\(4\) NULL$/);
    expect(statements[2]).toMatch(/ADD COLUMN IF NOT EXISTS `valide_at` DATETIME\(3\) NULL$/);
    expect(statements[3]).toMatch(/ADD COLUMN IF NOT EXISTS `vainqueur_tab_equipe_id` INTEGER NULL$/);
    expect(statements[4]).toMatch(/^CREATE TABLE IF NOT EXISTS `match_live_audit`/);
    expect(() => assertAdditiveStatements(statements)).not.toThrow();
  });

  it('VALIDE ajouté en DERNIÈRE position, défaut inchangé (ADR-007)', () => {
    expect(EXPECTED_ETAT_ENUM).toBe("enum('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE')");
    expect(statements[0]).toMatch(/'TERMINE','VALIDE'\) NOT NULL DEFAULT 'PLANIFIE'$/);
  });

  it('aucune reprise de données : ni UPDATE, ni DELETE, ni DROP', () => {
    const sansCommentaires = SQL.replace(/^--.*$/gm, '');
    expect(sansCommentaires).not.toMatch(/\b(UPDATE|DELETE|DROP|RENAME|TRUNCATE|INSERT)\b/i);
  });

  it("match_live_audit : sans FK vers match_live (l'audit survit au nettoyage), index (num_match, created_at)", () => {
    expect(statements[4]).not.toMatch(/FOREIGN KEY/i);
    expect(statements[4]).toMatch(/PRIMARY KEY \(`id`\)/);
    expect(statements[4]).toMatch(/INDEX `idx_mla_num_match` \(`num_match`, `created_at`\)/);
    expect(statements[4]).toMatch(/`action`\s+ENUM\('VALIDER','ROUVRIR'\) NOT NULL/);
  });

  it('identifiants extraits : nouvelle table, 3 colonnes sur match_live', () => {
    const ids = extractIdentifiers(SQL);
    expect(ids.tables).toEqual(['match_live_audit']);
    expect(ids.columns.match_live).toEqual(expect.arrayContaining(EXPECTED_MATCH_LIVE_VALIDATION_COLUMNS.map((c) => c.name)));
    expect(ids.columns.match_live_audit).toEqual(EXPECTED_AUDIT_COLUMNS.map((c) => c.name));
  });

  it('nullabilité des colonnes d’audit conforme au SQL', () => {
    for (const col of EXPECTED_AUDIT_COLUMNS) {
      const ligne = statements[4].split('\n').find((l) => l.trim().startsWith(`\`${col.name}\``))!;
      expect(ligne).toBeDefined();
      expect(/NOT NULL/.test(ligne)).toBe(!col.nullable);
    }
  });

  it('schema.prisma : VALIDE dans MatchLiveEtat, 3 champs MatchLive, modèle MatchLiveAudit', () => {
    const enumEtat = SCHEMA.slice(SCHEMA.indexOf('enum MatchLiveEtat'));
    const valeurs = enumEtat
      .slice(0, enumEtat.indexOf('}'))
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^[A-Z_]+$/.test(l));
    expect(valeurs).toEqual(['PLANIFIE', 'ANNONCE', 'EN_COURS', 'EN_PAUSE', 'TERMINE', 'VALIDE']);
    expect(SCHEMA).toMatch(/valideParInitiales\s+String\?\s+@map\("valide_par_initiales"\)\s+@db\.VarChar\(4\)/);
    expect(SCHEMA).toMatch(/valideAt\s+DateTime\?\s+@map\("valide_at"\)\s+@db\.DateTime\(3\)/);
    expect(SCHEMA).toMatch(/vainqueurTabEquipeId\s+Int\?\s+@map\("vainqueur_tab_equipe_id"\)/);
    expect(SCHEMA).toMatch(/enum MatchLiveAuditAction\s*\{\s*VALIDER\s+ROUVRIR\s/);
    const modele = SCHEMA.slice(SCHEMA.indexOf('model MatchLiveAudit'));
    expect(modele).toMatch(/@@map\("match_live_audit"\)/);
    expect(modele).toMatch(/@@index\(\[numMatch, createdAt\]/);
  });

  it('EXPECTED_SCHEMA reste le miroir du 04/09', () => {
    expect(EXPECTED_SCHEMA.tables.match_live.columns.map((c) => c.name)).not.toContain('valide_at');
  });
});

describe('Liste blanche additive après la migration validation', () => {
  it.each([
    MODIFY_ETAT,
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_par_initiales` VARCHAR(4) NULL',
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_at` DATETIME(3) NULL',
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `vainqueur_tab_equipe_id` INTEGER NULL',
    'CREATE TABLE IF NOT EXISTS `match_live_audit` (`id` INTEGER NOT NULL AUTO_INCREMENT, PRIMARY KEY (`id`))',
  ])('accepte : %s', (sql) => {
    expect(() => assertAdditiveStatements([sql])).not.toThrow();
  });

  it.each([
    // retrait d'une valeur
    "ALTER TABLE `match_live` MODIFY COLUMN `etat` ENUM('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','VALIDE') NOT NULL DEFAULT 'PLANIFIE'",
    // changement du défaut
    "ALTER TABLE `match_live` MODIFY COLUMN `etat` ENUM('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE') NOT NULL DEFAULT 'VALIDE'",
    // VALIDE ailleurs qu'en dernière position
    "ALTER TABLE `match_live` MODIFY COLUMN `etat` ENUM('VALIDE','PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE') NOT NULL DEFAULT 'PLANIFIE'",
    // suffixe glissé après le MODIFY admis
    `${MODIFY_ETAT}, DROP COLUMN \`score1_cache\``,
    // autre MODIFY
    'ALTER TABLE `match_live` MODIFY COLUMN `score1_cache` INTEGER NULL',
    // autre colonne sur match_live
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `arbitre` VARCHAR(50) NULL',
    // bonne colonne, mauvais type / nullabilité
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_par_initiales` VARCHAR(40) NULL',
    'ALTER TABLE `match_live` ADD COLUMN IF NOT EXISTS `valide_at` DATETIME(3) NOT NULL',
    // reprise de données
    "UPDATE `match_live` SET `etat` = 'VALIDE' WHERE `etat` = 'TERMINE'",
    'DROP TABLE `match_live_audit`',
    'DELETE FROM `match_live_audit`',
  ])('refuse : %s', (sql) => {
    expect(() => assertAdditiveStatements([sql])).toThrow(/hors périmètre additif/);
  });
});

describe('verifierMigrationValidation (lecture information_schema)', () => {
  type Col = {
    column_name: string;
    data_type: string;
    column_type: string;
    is_nullable: string;
    column_key: string;
    column_default: string | null;
  };
  const col = (name: string, type: string, nullable: boolean, extra: Partial<Col> = {}): Col => ({
    column_name: name,
    data_type: type,
    column_type: type,
    is_nullable: nullable ? 'YES' : 'NO',
    column_key: '',
    column_default: null,
    ...extra,
  });

  function base(live: Col[], audit: Col[]): PrismaClient {
    return {
      $queryRawUnsafe: jest.fn((_sql: string, table: string) =>
        Promise.resolve(table === 'match_live' ? live : table === 'match_live_audit' ? audit : []),
      ),
    } as unknown as PrismaClient;
  }

  const etatOk = col('etat', 'enum', false, {
    column_type: "enum('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE','VALIDE')",
    column_default: "'PLANIFIE'",
  });
  const liveOk = [etatOk, ...EXPECTED_MATCH_LIVE_VALIDATION_COLUMNS.map((c) => col(c.name, c.type, c.nullable))];
  const auditOk = EXPECTED_AUDIT_COLUMNS.map((c) =>
    col(c.name, c.type, c.nullable, c.name === 'id' ? { column_key: 'PRI' } : {}),
  );

  it('base conforme : aucune anomalie', async () => {
    expect(await verifierMigrationValidation(base(liveOk, auditOk))).toEqual([]);
  });

  it("ENUM sans VALIDE : anomalie sur le type de match_live.etat", async () => {
    const live = [
      { ...etatOk, column_type: "enum('PLANIFIE','ANNONCE','EN_COURS','EN_PAUSE','TERMINE')" },
      ...liveOk.slice(1),
    ];
    const anomalies = await verifierMigrationValidation(base(live, auditOk));
    expect(anomalies).toEqual([expect.stringContaining('match_live.etat : type')]);
  });

  it('défaut modifié : anomalie', async () => {
    const live = [{ ...etatOk, column_default: "'VALIDE'" }, ...liveOk.slice(1)];
    expect(await verifierMigrationValidation(base(live, auditOk))).toEqual([
      expect.stringContaining('défaut'),
    ]);
  });

  it('colonne de validation manquante et table d’audit absente', async () => {
    const anomalies = await verifierMigrationValidation(base([etatOk], []));
    expect(anomalies).toEqual(
      expect.arrayContaining([
        'match_live : colonne manquante valide_par_initiales',
        'table match_live_audit absente',
      ]),
    );
  });

  it('colonne inattendue dans match_live_audit', async () => {
    const anomalies = await verifierMigrationValidation(base(liveOk, [...auditOk, col('nom_utilisateur', 'varchar', true)]));
    expect(anomalies).toEqual(['match_live_audit : colonne inattendue nom_utilisateur']);
  });
});
