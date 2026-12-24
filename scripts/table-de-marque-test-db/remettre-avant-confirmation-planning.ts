// Base de TEST uniquement (ADR-002) : remet une édition CLOTUREE dans l'état
// « juste avant la ligne 5 de la check-list de clôture » (Planning confirmé,
// docs/specs/cloture-2-checklist-publication-planning.md §3), pour rejouer
// la confirmation depuis le simulateur.
//
// Lignes 2 à 4 (formule/poules, saison archivée, équipes et joueurs) restent
// faites ; seul ce qu'a écrit la confirmation est défait :
//   - bascule TERMINEE → EQUIPES_SYNCHRONISEES (terminee_at, nb_matchs_crees,
//     confirmation_id remis à NULL) ;
//   - TA_MATCHS, ta_classement, planning_match_slots, données live (même
//     périmètre que la purge, sauf ta_joueurs qui relève de la synchro) ;
//   - planning_match_groupes et planning_confirmations de l'édition ;
//   - créneaux d'activité de l'édition : CONFIRME → LIBRE, équipe retirée (le
//     simulateur ne lit que les créneaux LIBRE) ;
//   - affichage_planning_public = false (sinon la confirmation est refusée).
//
// Une sauvegarde JSON des lignes touchées est écrite dans out/ avant écriture.
//
// Usage (depuis back/) :
//   npx tsx scripts/table-de-marque-test-db/remettre-avant-confirmation-planning.ts --target=rchcu11_tournoi_test --edition=2 --dry-run
//   npx tsx scripts/table-de-marque-test-db/remettre-avant-confirmation-planning.ts --target=rchcu11_tournoi_test --edition=2
import * as fs from 'fs';
import * as path from 'path';
import { openGuardedClient, runMain } from './guard';

const j = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x), 2);

runMain(async () => {
  const argv = process.argv.slice(2);
  const editionArg = argv.find((a) => a.startsWith('--edition='));
  const editionId = Number(editionArg?.slice('--edition='.length));
  if (!Number.isInteger(editionId) || editionId <= 0) {
    throw new Error('--edition=<id> obligatoire');
  }
  const { prisma, args } = await openGuardedClient(
    argv.filter((a) => a !== editionArg),
  );
  try {
    const edition = await prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { id: true, nom: true, etape: true, affichagePlanningPublic: true },
    });
    if (!edition) throw new Error(`Édition ${editionId} introuvable`);
    if (edition.etape !== 'CLOTUREE') {
      throw new Error(`Édition ${editionId} à l'étape ${edition.etape}, CLOTUREE attendue`);
    }

    const autresEnCours = await prisma.planningBasculeSaison.findMany({
      where: { statut: { in: ['DUMP_OK', 'PURGEE', 'EQUIPES_SYNCHRONISEES'] } },
    });
    if (autresEnCours.length > 0) {
      throw new Error(
        `Bascule(s) déjà en cours (${autresEnCours.map((b) => `${b.id}:${b.statut}`).join(', ')}) : rien à défaire ici`,
      );
    }
    const bascule = await prisma.planningBasculeSaison.findFirst({
      where: { editionId, statut: 'TERMINEE' },
      orderBy: { id: 'desc' },
    });
    if (!bascule) throw new Error(`Aucune bascule TERMINEE pour l'édition ${editionId}`);
    if (!bascule.synchroAt) {
      throw new Error(`Bascule ${bascule.id} sans synchro_at : équipes jamais synchronisées`);
    }

    const sauvegarde = {
      edition,
      bascule,
      confirmations: await prisma.planningConfirmation.findMany({ where: { editionId } }),
      creneauxConfirmes: await prisma.creneauActivite.findMany({
        where: { editionId, statut: 'CONFIRME' },
      }),
      matchGroupes: await prisma.planningMatchGroupe.findMany({ where: { editionId } }),
      slots: await prisma.planningMatchSlot.findMany({}),
      taMatchs: await prisma.taMatch.findMany({}),
      taClassement: await prisma.taClassement.findMany({}),
      matchLive: await prisma.matchLive.findMany({}),
      matchPreparation: await prisma.matchPreparation.findMany({}),
      matchBut: await prisma.matchBut.findMany({}),
      matchPenalite: await prisma.matchPenalite.findMany({}),
      matchEvenement: await prisma.matchEvenement.findMany({}),
    };
    const volumes = Object.fromEntries(
      Object.entries(sauvegarde)
        .filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, (v as unknown[]).length]),
    );
    console.log(`Édition ${editionId} « ${edition.nom} » (${edition.etape}, publié=${edition.affichagePlanningPublic})`);
    console.log(`Bascule ${bascule.id} : ${bascule.statut} → EQUIPES_SYNCHRONISEES`);
    console.log(`Lignes touchées : ${JSON.stringify(volumes)}`);

    if (args.dryRun) {
      console.log('Essai à blanc : aucune écriture.');
      return 0;
    }

    const outDir = path.resolve(__dirname, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    const fichier = path.join(
      outDir,
      `sauvegarde-avant-remise-etape5-ed${editionId}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    );
    fs.writeFileSync(fichier, j(sauvegarde));
    console.log(`Sauvegarde : ${fichier}`);

    const resultat = await prisma.$transaction(
      async (tx) => {
        const maj = await tx.planningBasculeSaison.updateMany({
          where: { id: bascule.id, statut: 'TERMINEE' },
          data: {
            statut: 'EQUIPES_SYNCHRONISEES',
            termineeAt: null,
            nbMatchsCrees: null,
            confirmationId: null,
          },
        });
        if (maj.count !== 1) throw new Error(`Bascule ${bascule.id} modifiée entre-temps`);
        return {
          match_but: (await tx.matchBut.deleteMany({})).count,
          match_penalite: (await tx.matchPenalite.deleteMany({})).count,
          match_live: (await tx.matchLive.deleteMany({})).count,
          match_preparation: (await tx.matchPreparation.deleteMany({})).count,
          match_evenements: (await tx.matchEvenement.deleteMany({})).count,
          planning_match_slots: (await tx.planningMatchSlot.deleteMany({})).count,
          planning_match_groupes: (await tx.planningMatchGroupe.deleteMany({ where: { editionId } })).count,
          TA_MATCHS: (await tx.taMatch.deleteMany({})).count,
          ta_classement: (await tx.taClassement.deleteMany({})).count,
          planning_confirmations: (await tx.planningConfirmation.deleteMany({ where: { editionId } })).count,
          creneaux_liberes: (
            await tx.creneauActivite.updateMany({
              where: { editionId, statut: 'CONFIRME' },
              data: { statut: 'LIBRE', equipeId: null, equipeLabel: null },
            })
          ).count,
          edition_depubliee: (
            await tx.inscEdition.updateMany({
              where: { id: editionId, affichagePlanningPublic: true },
              data: { affichagePlanningPublic: false },
            })
          ).count,
        };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    console.log(`Fait : ${JSON.stringify(resultat)}`);
    return 0;
  } finally {
    await prisma.$disconnect();
  }
});
