import { spawnSync } from 'child_process';
import * as path from 'path';

// Vrais lancements des deux points d'entrée de restauration (B14), refus AVANT connexion :
// URL fictives (hôte inexistant), aucun accès réseau réel.

const BACK = path.resolve(__dirname, '../..');
const TSX = path.join(BACK, 'node_modules/tsx/dist/cli.mjs');
const FAKE_TEST_URL =
  'mysql://user:Passw0rdSecret@invalid.example:3306/rchcu11_tournoi_test';
const FAKE_PROD_URL =
  'mysql://user:Passw0rdSecret@invalid.example:3306/rchcu11_tournoi';

function run(script: string, args: string[], env: Record<string, string>) {
  const result = spawnSync(process.execPath, [TSX, script, ...args], {
    cwd: BACK,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      DB_NAME: '',
      DATABASE_URL: '',
      PROD_DATABASE_URL: '',
      ...env,
    },
  });
  return { code: result.status, out: `${result.stdout}\n${result.stderr}` };
}

describe('restaurer-dump-ta.ts (base de test, ADR-002)', () => {
  jest.setTimeout(120_000);
  const SCRIPT = 'scripts/table-de-marque-test-db/restaurer-dump-ta.ts';

  it('exige une source (--fichier ou --bascule)', () => {
    const { code, out } = run(SCRIPT, ['--target=rchcu11_tournoi_test'], {
      DATABASE_URL: FAKE_TEST_URL,
    });
    expect(code).toBe(1);
    expect(out).toMatch(/Source obligatoire/);
  });

  it('refuse la base de PRODUCTION, sans connexion ni secret affiché', () => {
    const { code, out } = run(
      SCRIPT,
      ['--target=rchcu11_tournoi', '--bascule=1'],
      { DATABASE_URL: FAKE_PROD_URL },
    );
    expect(code).toBe(1);
    expect(out).toMatch(
      /seules les bases se terminant par « _test » sont autorisées/,
    );
    expect(out).not.toMatch(/Cible :/);
    expect(out).not.toMatch(/Passw0rdSecret/);
  });

  it('refuse sans --target et un argument inconnu', () => {
    expect(
      run(SCRIPT, ['--bascule=1'], { DATABASE_URL: FAKE_TEST_URL }).out,
    ).toMatch(/--target=<base> est obligatoire/);
    expect(
      run(SCRIPT, ['--target=rchcu11_tournoi_test', '--bascule=1', '--apply'], {
        DATABASE_URL: FAKE_TEST_URL,
      }).out,
    ).toMatch(/Argument inconnu : --apply/);
  });
});

describe('restaurer-dump-ta-prod.ts (prod uniquement)', () => {
  jest.setTimeout(120_000);
  const SCRIPT = 'scripts/prod-bascule/restaurer-dump-ta-prod.ts';

  it('refuse une URL qui ne vise pas rchcu11_tournoi (base de test comprise)', () => {
    const { code, out } = run(
      SCRIPT,
      ['--target=rchcu11_tournoi', '--bascule=1'],
      { PROD_DATABASE_URL: FAKE_TEST_URL },
    );
    expect(code).toBe(1);
    expect(out).toMatch(/seule « rchcu11_tournoi » est autorisée/);
    expect(out).not.toMatch(/Passw0rdSecret/);
  });

  it('exige --target=rchcu11_tournoi', () => {
    const { code, out } = run(SCRIPT, ['--bascule=1'], {
      PROD_DATABASE_URL: FAKE_PROD_URL,
    });
    expect(code).toBe(1);
    expect(out).toMatch(/--target=rchcu11_tournoi est obligatoire/);
  });

  it('refuse un argument inconnu (pas de --dry-run détourné) et une source absente', () => {
    expect(
      run(SCRIPT, ['--target=rchcu11_tournoi', '--bascule=1', '--dry-run'], {
        PROD_DATABASE_URL: FAKE_PROD_URL,
      }).out,
    ).toMatch(/Argument inconnu : --dry-run/);
    expect(
      run(SCRIPT, ['--target=rchcu11_tournoi'], {
        PROD_DATABASE_URL: FAKE_PROD_URL,
      }).out,
    ).toMatch(/Source obligatoire/);
  });
});
