// Diagnostic LECTURE SEULE (base de TEST) : rejoue les gardes d'entrée de POST /planning/:id/confirmer.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { openGuardedClient, redact, runMain } from './guard';
runMain(async () => {
  const argv = process.argv.slice(2);
  const editionArg = argv.find((a) => a.startsWith('--edition='));
  const editionId = Number(editionArg?.slice('--edition='.length));
  const { prisma: garde } = await openGuardedClient(argv.filter((a) => a !== editionArg));
  await garde.$disconnect();
  process.env.CACHE_WARMUP_ENABLED = 'false';
  const { AppModule } = await import('../../dist/app.module');
  const { SaisonTaGuardService } = await import('../../dist/planning/application/services/saison-ta-guard.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const g = app.get(SaisonTaGuardService);
    console.log('diagnostic :', JSON.stringify(await g.diagnostiquer(editionId)).slice(0, 800));
    try { await g.assertConfirmationAutorisee(editionId); console.log('garde-fou saison : OK'); }
    catch (e) { console.log('garde-fou saison : ' + redact(JSON.stringify((e as any).response ?? (e as Error).message)).slice(0, 800)); }
  } finally { await app.close(); }
  return 0;
});
