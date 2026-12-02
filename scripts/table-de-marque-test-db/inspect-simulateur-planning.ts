// Diagnostic EN LECTURE SEULE : état de la base de TEST pour le simulateur de planning
// (POST /planning/:editionId/simuler). Aucune écriture.
//
// Usage : npx tsx scripts/table-de-marque-test-db/inspect-simulateur-planning.ts --target=rchcu11_tournoi_test
import { openGuardedClient, runMain } from './guard';

const j = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? Number(x) : x));

runMain(async () => {
  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const q = <T = Record<string, unknown>>(sql: string, ...p: unknown[]) =>
    prisma.$queryRawUnsafe<T[]>(sql, ...p);
  try {
    // 1. Parité schéma Prisma ↔ base : chaque modèle planning lu via Prisma.
    console.log('\n== Lecture Prisma par modèle (erreur = colonne/table manquante) ==');
    const modeles: [string, () => Promise<unknown>][] = [
      ['InscEdition', () => prisma.inscEdition.findFirst()],
      ['InscEditionJour', () => prisma.inscEditionJour.findFirst()],
      ['InscInscription', () => prisma.inscInscription.findFirst()],
      ['InscEquipeReferentiel', () => prisma.inscEquipeReferentiel.findFirst()],
      ['TaEquipe', () => prisma.taEquipe.findFirst()],
      ['TaMatch', () => prisma.taMatch.findFirst()],
      ['ActiviteCatalogue', () => prisma.activiteCatalogue.findFirst()],
      ['CreneauActivite', () => prisma.creneauActivite.findFirst()],
      ['PlanningConfirmation', () => prisma.planningConfirmation.findFirst()],
      ['PlanningMatchSlot', () => prisma.planningMatchSlot.findFirst()],
      ['PlanningBasculeSaison', () => prisma.planningBasculeSaison.findFirst()],
      ['FormatPhase', () => prisma.formatPhase.findFirst()],
      ['FormatPhaseJour', () => prisma.formatPhaseJour.findFirst()],
      ['FormatGroupe', () => prisma.formatGroupe.findFirst()],
      ['FormatPlace', () => prisma.formatPlace.findFirst()],
      ['FormatLien', () => prisma.formatLien.findFirst()],
      ['FormatMeta', () => prisma.formatMeta.findFirst()],
    ];
    for (const [nom, f] of modeles) {
      try {
        await f();
        console.log(`  OK  ${nom}`);
      } catch (e) {
        const msg = (e as Error).message.split('\n').filter(Boolean).slice(-2).join(' | ');
        console.log(`  KO  ${nom} : ${msg}`);
      }
    }

    console.log('\n== Éditions ==');
    const editions = await q(
      `SELECT id, nom, categorie, annee, etape, date_debut, date_fin_debut, date_fin_fin, nb_places_max,
              duree_surfacage_min, duree_match_poule_min, duree_match_final_min, duree_inter_match_min,
              nb_patinoires, nb_poules, nb_equipes_par_poule, nb_equipes_qualifiees_par_poule,
              format_phase_finale, surfacage_tous_les_n_matchs, surfacage_avant_finale,
              delai_cloture_classement_min, CAST(delai_min_activite AS CHAR) AS delai_min_activite
         FROM insc_editions ORDER BY id`,
    );
    for (const e of editions) console.log('  ' + j(e));

    for (const e of editions) {
      const id = Number(e.id);
      console.log(`\n== Édition ${id} (${e.nom} ${e.annee}, ${e.etape}) ==`);
      console.log('  jours :');
      for (const r of await q(
        `SELECT id, numero_jour, date, heure_debut, heure_fin, type_journee FROM insc_edition_jours WHERE edition_id=? ORDER BY numero_jour`,
        id,
      ))
        console.log('    ' + j(r));
      console.log(
        '  inscriptions par statut : ' +
          j(
            await q(
              `SELECT statut, COUNT(*) n, SUM(equipe_ref_id IS NULL) sans_ref FROM insc_inscriptions WHERE edition_id=? GROUP BY statut`,
              id,
            ),
          ),
      );
      console.log(
        '  inscriptions retenues sans ta_equipes liée : ' +
          j(
            await q(
              `SELECT i.id, i.equipe_nom, i.statut FROM insc_inscriptions i
                 LEFT JOIN ta_equipes t ON t.EQUIPE_REF_ID = i.equipe_ref_id
                WHERE i.edition_id=? AND i.equipe_ref_id IS NOT NULL
                  AND i.statut NOT IN ('LISTE_ATTENTE','REFUSEE') AND t.ID IS NULL`,
              id,
            ),
          ),
      );
      console.log('  format_meta : ' + j(await q(`SELECT * FROM format_meta WHERE edition_id=?`, id)));
      const phases = await q(`SELECT id, nom, ordre FROM format_phases WHERE edition_id=? ORDER BY ordre`, id);
      for (const p of phases) {
        const jours = await q(
          `SELECT pj.edition_jour_id, ej.numero_jour, pj.nb_tours FROM format_phase_jours pj
             LEFT JOIN insc_edition_jours ej ON ej.id = pj.edition_jour_id WHERE pj.phase_id=?`,
          p.id,
        );
        console.log(`  phase ${p.ordre} « ${p.nom} » (id ${p.id}) jours=${j(jours)}`);
        const groupes = await q(`SELECT id, nom, ordre, formule FROM format_groupes WHERE phase_id=? ORDER BY ordre`, p.id);
        for (const g of groupes) {
          const places = await q(
            `SELECT id, position, origine, alias_label, equipe_ref_id, equipe_libelle FROM format_places WHERE groupe_id=? ORDER BY position`,
            g.id,
          );
          const liens = await q(
            `SELECT rang_source, etat, groupe_cible_id, place_cible_id FROM format_liens WHERE groupe_source_id=? ORDER BY rang_source`,
            g.id,
          );
          console.log(`    groupe ${g.ordre} « ${g.nom} » ${g.formule} (id ${g.id}) : ${places.length} places`);
          console.log(
            '      places : ' +
              places
                .map((pl) => `${pl.position}:${pl.origine}${pl.alias_label ? '(' + pl.alias_label + ')' : ''}${pl.equipe_ref_id ? ' ref=' + pl.equipe_ref_id : ''}${pl.equipe_libelle ? ' lib=' + pl.equipe_libelle : ''}`)
                .join(', '),
          );
          console.log('      liens  : ' + liens.map((l) => `r${l.rang_source}:${l.etat}→g${l.groupe_cible_id ?? '-'}/p${l.place_cible_id ?? '-'}`).join(', '));
        }
      }
      console.log(
        '  catalogue activités : ' +
          j(await q(`SELECT id, label, duree_par_equipe_min, capacite_parallele FROM planning_activites_catalogue WHERE edition_id=?`, id)),
      );
      console.log(
        '  créneaux activité : ' +
          j(
            await q(
              `SELECT c.date, a.label, c.statut, COUNT(*) n, MIN(c.heure_debut) debut, MAX(c.heure_debut) fin
                 FROM planning_creneaux_activite c JOIN planning_activites_catalogue a ON a.id=c.activite_id
                WHERE c.edition_id=? GROUP BY c.date, a.label, c.statut ORDER BY c.date`,
              id,
            ),
          ),
      );
      console.log('  confirmations : ' + j(await q(`SELECT * FROM planning_confirmations WHERE edition_id=?`, id)));
      console.log(
        '  bascules : ' +
          j(await q(`SELECT id, edition_sortante_id, statut, dump_at, terminee_at, abandonnee_at FROM planning_bascules_saison WHERE edition_id=?`, id)),
      );
      console.log('  slots : ' + j(await q(`SELECT COUNT(*) n, SUM(resolu) resolus FROM planning_match_slots WHERE edition_id=?`, id)));
    }

    console.log('\n== Tables legacy TA_* ==');
    console.log(
      '  TA_MATCHS : ' +
        j(
          await q(
            `SELECT COUNT(*) n, SUM(NUM_MATCH<=100) n5v5, SUM(NUM_MATCH>100) n3v3, MIN(NUM_MATCH) mini, MAX(NUM_MATCH) maxi,
                    MIN(DATEHEURE) d1, MAX(DATEHEURE) d2 FROM TA_MATCHS`,
          ),
        ),
    );
    console.log(
      '  ta_equipes : ' +
        j(await q(`SELECT COUNT(*) n, SUM(EQUIPE_REF_ID IS NOT NULL) liees FROM ta_equipes`)),
    );
    console.log('  ta_classement : ' + j(await q(`SELECT COUNT(*) n FROM ta_classement`)));
    console.log('  match_live : ' + j(await q(`SELECT etat, COUNT(*) n FROM match_live GROUP BY etat`)));
    console.log(
      '  référentiel : ' +
        j(await q(`SELECT COUNT(*) n, SUM(active) actives, SUM(groupe_regional IS NOT NULL) avec_groupe FROM insc_equipes_referentiel`)),
    );
  } finally {
    await prisma.$disconnect();
  }
});
