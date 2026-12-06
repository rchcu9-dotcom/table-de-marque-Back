// Diagnostic SANS EFFET sur la base de TEST : rejoue POST /planning/:id/simuler puis
// l'écriture des matchs de la confirmation (PrismaPlanningMatchWriter.ecrireMatchs)
// dans une transaction volontairement annulée à la fin. Mesure la durée et capture
// l'erreur SQL/Prisma exacte. Rien n'est conservé (rollback), le cache de simulation
// du back en cours d'exécution n'est pas touché (processus séparé).
//
// Usage (depuis back/) :
//   npx tsx scripts/table-de-marque-test-db/diagnostic-confirmation-planning.ts --target=rchcu11_tournoi_test --edition=2
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { openGuardedClient, redact, runMain } from './guard';

class Annulation extends Error {}

runMain(async () => {
  const argv = process.argv.slice(2);
  const editionArg = argv.find((a) => a.startsWith('--edition='));
  const editionId = Number(editionArg?.slice('--edition='.length));
  if (!Number.isInteger(editionId) || editionId <= 0) throw new Error('--edition=<id> obligatoire');
  // Garde-fou ADR-002 avant tout démarrage de l'application.
  const { prisma: garde } = await openGuardedClient(argv.filter((a) => a !== editionArg));
  await garde.$disconnect();

  process.env.CACHE_WARMUP_ENABLED = 'false';
  const { AppModule } = await import('../../dist/app.module');
  const { SimulerPlanningUseCase } = await import('../../dist/planning/application/use-cases/simuler-planning.usecase');
  const { PlanningPrismaService } = await import('../../dist/planning/infrastructure/persistence/planning-prisma.service');
  const { PrismaPlanningMatchWriter } = await import('../../dist/planning/infrastructure/persistence/prisma-planning-match-writer.repository');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const simulation = await app.get(SimulerPlanningUseCase).execute(editionId, {} as never);
    const s = simulation as unknown as {
      matches: { numMatch: number; groupeId?: number | null; equipe1Nom: string; equipe2Nom: string }[];
      surfacages?: { numMatch: number }[];
      equipes: { fictive?: boolean; equipeId?: number | null; ref: string }[];
      activites: unknown[];
      violations?: unknown[];
    };
    console.log(
      `Simulation : ${s.matches.length} matchs, ${s.surfacages?.length ?? 0} surfaçages, ` +
        `${s.activites.length} activités, ${s.equipes.filter((e) => e.fictive).length} équipe(s) fictive(s)`,
    );
    const longs = s.matches.flatMap((m) => [m.equipe1Nom, m.equipe2Nom]).filter((n) => (n ?? '').length > 50);
    if (longs.length) console.log(`Libellés > 50 car. : ${[...new Set(longs)].join(' | ')}`);
    const nums = [...s.matches.map((m) => m.numMatch), ...(s.surfacages ?? []).map((x) => x.numMatch)];
    const doublons = nums.filter((n, i) => nums.indexOf(n) !== i);
    if (doublons.length) console.log(`Numéros en double : ${doublons.join(',')}`);

    const reel = app.get(PlanningPrismaService);
    let requetes = 0;
    reel.$on?.('query' as never, () => requetes++);
    // Même appel que la confirmation, mais transaction à délai long et annulée à la fin.
    const proxy = new Proxy(reel, {
      get(target, prop, recv) {
        if (prop === '$transaction') {
          return (fn: (tx: unknown) => Promise<unknown>) =>
            target.$transaction(
              async (tx) => {
                await fn(tx);
                throw new Annulation();
              },
              { timeout: 120_000, maxWait: 10_000 },
            );
        }
        return Reflect.get(target, prop, recv);
      },
    });
    const writer = new PrismaPlanningMatchWriter(proxy as never);
    const equipeIdByRef = new Map(
      s.equipes.filter((e) => e.equipeId != null).map((e) => [e.ref, e.equipeId as number]),
    );
    const t0 = Date.now();
    try {
      await writer.ecrireMatchs(s.matches as never, equipeIdByRef, editionId, (s.surfacages ?? []) as never);
      console.log('Écriture terminée sans annulation ?!');
    } catch (e) {
      const ms = Date.now() - t0;
      if (e instanceof Annulation) {
        console.log(`Écriture des matchs OK (annulée) en ${ms} ms — limite Prisma par défaut d'une transaction : 5000 ms`);
      } else {
        console.log(`ÉCHEC de l'écriture après ${ms} ms : ${redact(String((e as Error).message)).slice(0, 1500)}`);
      }
    }
  } finally {
    await app.close();
  }
  return 0;
});
