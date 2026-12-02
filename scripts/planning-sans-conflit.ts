/**
 * Génère une simulation de planning sans violation et l'écrit au format
 * d'import JSON v1 (spec planning-import-export-simulation-json).
 *
 * Aucune écriture en base : simulation, ajustements et import vivent dans le
 * cache mémoire du contexte Nest lancé par ce script. Base `*_test` exigée.
 *
 * Usage (depuis back/) :
 *   npx ts-node -r tsconfig-paths/register --transpile-only scripts/planning-sans-conflit.ts [editionId] [sortie.json]
 */
import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { SimulerPlanningUseCase } from '../src/planning/application/use-cases/simuler-planning.usecase';
import { AjusterSimulationUseCase } from '../src/planning/application/use-cases/ajuster-simulation.usecase';
import { AjusterActiviteSimulationUseCase } from '../src/planning/application/use-cases/ajuster-activite-simulation.usecase';
import { GetSuggestionsCorrectionUseCase } from '../src/planning/application/use-cases/get-suggestions-correction.usecase';
import { ReplacerActivitesEquipeUseCase } from '../src/planning/application/use-cases/replacer-activites-equipe.usecase';
import { ExporterSimulationUseCase } from '../src/planning/application/use-cases/exporter-simulation.usecase';
import { ImporterSimulationUseCase } from '../src/planning/application/use-cases/importer-simulation.usecase';

type Sim = {
  id: string;
  violations: string[];
  violationsDetail?: {
    id: string;
    type: string;
    jour: number | null;
    equipe: { ref: string } | null;
    message: string;
  }[];
};

function nomBase(): string {
  try {
    const n = new URL(process.env.DATABASE_URL ?? '').pathname.replace(/^\//, '');
    if (n) return n;
  } catch {
    /* repli */
  }
  return process.env.DB_NAME ?? '';
}

async function main() {
  const editionId = Number(process.argv[2] ?? 2);
  const sortie = resolve(
    process.argv[3] ??
      `../data/exports/planning-simulation-edition${editionId}-sans-conflit.json`,
  );
  if (!nomBase().endsWith('_test')) {
    throw new Error(`Base ${nomBase()} refusée : *_test exigée (ADR-002)`);
  }
  process.env.CACHE_WARMUP_ENABLED = 'false';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const simuler = app.get(SimulerPlanningUseCase);
    const ajuster = app.get(AjusterSimulationUseCase);
    const ajusterAct = app.get(AjusterActiviteSimulationUseCase);
    const suggestions = app.get(GetSuggestionsCorrectionUseCase);
    const replacer = app.get(ReplacerActivitesEquipeUseCase);
    const exporter = app.get(ExporterSimulationUseCase);
    const importer = app.get(ImporterSimulationUseCase);

    let sim = (await simuler.execute(editionId, {})) as unknown as Sim;
    console.log(`Simulation ${sim.id} : ${sim.violations.length} violation(s)`);
    sim.violations.forEach((v) => console.log('  -', v));

    const tentes = new Set<string>();
    for (let tour = 0; tour < 200 && sim.violations.length > 0; tour++) {
      const avant = sim.violations.length;
      let progres = false;
      for (const v of sim.violationsDetail ?? []) {
        // 1) Suggestions du back (DELAI, CHEVAUCHEMENT)
        const props = suggestions.execute(editionId, sim.id, v.id);
        const best = [...props]
          .filter((p) => p.delta.apres < p.delta.avant)
          .sort(
            (a, b) =>
              a.delta.bloquantesApres - b.delta.bloquantesApres ||
              a.delta.apres - b.delta.apres ||
              Math.abs(a.decalageMin) - Math.abs(b.decalageMin),
          )[0];
        if (best) {
          sim = (
            best.cible.kind === 'match'
              ? await ajuster.execute(editionId, sim.id, best.cible.numMatch, {
                  dateHeure: new Date(best.nouvelleHeure),
                })
              : await ajusterAct.execute(
                  editionId,
                  sim.id,
                  best.cible.creneauId,
                  best.cible.equipeRef,
                  { debut: new Date(best.nouvelleHeure) },
                )
          ) as unknown as Sim;
          console.log(`  ✔ ${best.libelle} → ${sim.violations.length} violation(s)`);
          progres = true;
          break;
        }
        // 2) Replacer les activités de l'équipe ce jour-là
        const cle = `${v.equipe?.ref}:${v.jour}`;
        if (v.equipe && v.jour != null && !tentes.has(cle)) {
          tentes.add(cle);
          const r = (await replacer.execute(
            editionId,
            sim.id,
            v.equipe.ref,
            v.jour,
          )) as unknown as Sim;
          if (r.violations.length < avant) {
            sim = r;
            console.log(`  ✔ activités replacées (${cle}) → ${sim.violations.length}`);
            progres = true;
            break;
          }
          sim = r; // le cache porte désormais r ; on continue depuis là
        }
      }
      if (!progres) break;
    }

    console.log(`Après corrections : ${sim.violations.length} violation(s)`);
    sim.violations.forEach((v) => console.log('  -', v));

    const fichier = exporter.executeJson(editionId, sim.id);
    const controle = (await importer.execute(
      editionId,
      JSON.parse(JSON.stringify(fichier)),
    )) as unknown as Sim;
    console.log(`Contrôle par réimport : ${controle.violations.length} violation(s)`);
    writeFileSync(sortie, JSON.stringify(fichier, null, 2) + '\n', 'utf8');
    console.log(`Fichier : ${sortie}`);
    if (controle.violations.length > 0) process.exitCode = 2;
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
