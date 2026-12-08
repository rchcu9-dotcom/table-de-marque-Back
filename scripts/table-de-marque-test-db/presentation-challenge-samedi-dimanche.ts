// Base de TEST uniquement (garde-fou ADR-002) : corrige le texte de présentation
// du challenge (spec ux-infos-coherence-avec-formule, R2 bis tranché par Lionel le
// 2026-12-07 : « juste corriger le texte »). Le challenge se déroule en deux temps :
// épreuves par équipe le samedi, finales individuelles (vitesse, gardiens) le dimanche.
//
// Remplacements de sous-chaînes, article par article (chapitre + titre, ancien ou
// nouveau). Idempotent : un remplacement déjà appliqué est ignoré ; un texte qui ne
// contient ni l'ancienne ni la nouvelle version est signalé et laissé tel quel
// (texte retouché entre-temps dans l'admin).
//
//   pnpm exec tsx scripts/table-de-marque-test-db/presentation-challenge-samedi-dimanche.ts --target=rchcu11_tournoi_test [--dry-run]
//
// Prod : jamais par ce script — même correction à reporter dans /admin/presentation-tournoi
// (ou via le runner gardé back/scripts/prod-bascule/, après validation de Lionel).
import { openGuardedClient, redact } from './guard';

type Champ =
  | 'titre'
  | 'titreEn'
  | 'description'
  | 'descriptionEn'
  | 'descriptionCourte'
  | 'descriptionCourteEn';

type Correction = {
  groupe: string;
  /** Titres acceptés pour retrouver l'article (ancien puis nouveau). */
  titres: string[];
  remplacements: { champ: Champ; avant: string; apres: string }[];
};

export const CORRECTIONS: Correction[] = [
  {
    groupe: 'Présentation',
    titres: ['Informations'],
    remplacements: [
      {
        champ: 'description',
        avant:
          "De nombreux challenges d'adresse et de vitesse seront organisés sur la seconde glace tout au long du tournoi pendant les deux jours avec un classement final et des récompenses.",
        apres:
          "Un challenge d'adresse et de vitesse est organisé sur la seconde glace, en deux temps : le samedi, chaque équipe y passe ses épreuves ensemble, à l'horaire indiqué dans le planning ; le dimanche, les meilleurs qualifiés de la veille disputent les finales individuelles (vitesse et gardiens). Classement final et récompenses à la clé.",
      },
      {
        champ: 'descriptionEn',
        avant:
          'Numerous skill and speed challenges will be organized on the second ice throughout the tournament during the two days with a final ranking and rewards.',
        apres:
          'A skill and speed challenge is organized on the second ice, in two stages: on Saturday, each team goes through its events together, at the time shown in the schedule; on Sunday, the best qualifiers from the day before compete in the individual finals (speed and goalies). Final ranking and rewards at stake.',
      },
    ],
  },
  {
    groupe: 'Challenge',
    titres: ['Présentation'],
    remplacements: [
      {
        champ: 'description',
        avant:
          'En parallèle du tournoi par équipe, chaque joueur sera invité à mettre en valeur sa technique individuelle.\n\nLe Challenge « Combiné » :\nLe premier jour, chaque équipe',
        apres:
          "En parallèle du tournoi par équipe, chaque joueur sera invité à mettre en valeur sa technique individuelle. Le challenge se déroule en deux temps :\n- le samedi, les épreuves par équipe : chaque équipe passe ensemble sur la seconde glace, à l'horaire indiqué dans le planning ;\n- le dimanche, les finales individuelles, réservées aux meilleurs joueurs et gardiens qualifiés la veille.\n\nLe Challenge « Combiné » (samedi, par équipe) :\nChaque équipe",
      },
      {
        champ: 'description',
        avant:
          'Le Challenge « Vitesse » :\nLe second jour les deux meilleurs de chaque équipe du défi de vitesse seront sélectionnés pour participer à des finales de vitesse.',
        apres:
          'Le Challenge « Vitesse » (finales individuelles le dimanche) :\nLes deux meilleurs temps de chaque équipe au défi de vitesse du samedi sont qualifiés pour les finales de vitesse du dimanche.',
      },
      {
        champ: 'description',
        avant:
          'Le Challenge « Gardien » :\nLe second jour, une épreuve de tirs sera organisée.',
        apres:
          'Le Challenge « Gardien » (finale individuelle le dimanche) :\nLe samedi, chaque gardien réalise une gamme chronométrée avec son équipe. Le dimanche, une épreuve de tirs sera organisée.',
      },
      {
        champ: 'description',
        avant: 'par leur résultat aux gammes (exercices du premier jour).',
        apres: 'par leur résultat aux gammes (exercices du samedi).',
      },
      {
        champ: 'descriptionEn',
        avant:
          'In parallel with the team tournament, each player will be invited to highlight his individual technique.\n\nThe "Combined" Challenge:\nOn the first day, each team',
        apres:
          'In parallel with the team tournament, each player will be invited to highlight their individual technique. The challenge takes place in two stages:\n- on Saturday, the team events: each team goes onto the second ice together, at the time shown in the schedule;\n- on Sunday, the individual finals, for the best players and goalies who qualified the day before.\n\nThe "Combined" Challenge (Saturday, by team):\nEach team',
      },
      {
        champ: 'descriptionEn',
        avant:
          'The "Speed" Challenge:\nOn the second day, the top two from each team in the Speed Challenge will be selected to compete in Speed Finals.',
        apres:
          'The "Speed" Challenge (individual finals on Sunday):\nThe two best times of each team in Saturday\'s speed event qualify for the Sunday speed finals.',
      },
      {
        champ: 'descriptionEn',
        avant:
          'The "Keeper" Challenge:\nOn the second day, a shooting event will be organised.',
        apres:
          'The "Keeper" Challenge (individual final on Sunday):\nOn Saturday, each goalie performs a timed drill with their team. On Sunday, a shooting event will be organised.',
      },
      {
        champ: 'descriptionEn',
        avant: "by their result in the previous day's drills.",
        apres: "by their result in Saturday's drills.",
      },
      {
        champ: 'descriptionCourte',
        avant:
          'En parallèle du tournoi, place à la technique individuelle : précision, agilité, vitesse, et une épreuve dédiée aux gardiens.',
        apres:
          'En parallèle du tournoi, place à la technique individuelle : épreuves par équipe le samedi (précision, agilité, vitesse, gardiens), finales individuelles le dimanche.',
      },
      {
        champ: 'descriptionCourteEn',
        avant:
          "Alongside the tournament, it's time for individual skill: precision, agility, speed, and a dedicated goalie event.",
        apres:
          "Alongside the tournament, it's time for individual skill: team events on Saturday (precision, agility, speed, goalies), individual finals on Sunday.",
      },
    ],
  },
  {
    groupe: 'Challenge',
    titres: ['Jour 1', 'Samedi : épreuves par équipe'],
    remplacements: [
      { champ: 'titre', avant: 'Jour 1', apres: 'Samedi : épreuves par équipe' },
      { champ: 'titreEn', avant: 'Day 1', apres: 'Saturday: team events' },
      {
        champ: 'description',
        avant: 'Le challenge « Tir » se déroule le premier jour, selon le planning challenge équipe.',
        apres: "Le challenge « Tir » se déroule le samedi, avec toute l'équipe, selon le planning challenge équipe.",
      },
      {
        champ: 'description',
        avant:
          ' Une première phase de sélection le premier jour, dont les performances sont reportées dans le Challenge Combiné\n Une seconde phase finale le deuxième jour, dont les performances déterminent le classement du Challenge Vitesse phase de sélection.\nElle se déroule le premier jour selon le planning challenge équipe.',
        apres:
          ' Une première phase de sélection le samedi, avec toute l\'équipe, dont les performances sont reportées dans le Challenge Combiné\n Une phase finale individuelle le dimanche, dont les performances déterminent le classement du Challenge Vitesse.\nLa phase de sélection se déroule le samedi selon le planning challenge équipe.',
      },
      {
        champ: 'description',
        avant: 'les évaluations du challenge  Gardien se déroulent le premier jour, selon le planning challenge équipe.',
        apres: 'les évaluations du challenge Gardien se déroulent le samedi, avec leur équipe, selon le planning challenge équipe.',
      },
      {
        champ: 'descriptionEn',
        avant: 'The "Shooting" challenge takes place on the first day, according to the team challenge schedule.',
        apres: 'The "Shooting" challenge takes place on Saturday, with the whole team, according to the team challenge schedule.',
      },
      {
        champ: 'descriptionEn',
        avant:
          ' A first selection phase on the first day, whose results count towards the Combined Challenge\n A second, final phase on the second day, whose results determine the Speed Challenge ranking.\nThe selection phase takes place on the first day according to the team challenge schedule.',
        apres:
          ' A first selection phase on Saturday, with the whole team, whose results count towards the Combined Challenge\n An individual final phase on Sunday, whose results determine the Speed Challenge ranking.\nThe selection phase takes place on Saturday according to the team challenge schedule.',
      },
      {
        champ: 'descriptionEn',
        avant: 'the Goalie challenge assessments take place on the first day, according to the team challenge schedule.',
        apres: 'the Goalie challenge assessments take place on Saturday, with their team, according to the team challenge schedule.',
      },
      {
        champ: 'descriptionCourte',
        avant:
          'Trois épreuves individuelles le premier jour : précision de tir sur cibles, slalom chronométré, et qualifications du challenge vitesse.',
        apres:
          "Le samedi, chaque équipe passe ensemble ses épreuves : précision de tir sur cibles, slalom chronométré, qualifications du challenge vitesse et gamme des gardiens.",
      },
      {
        champ: 'descriptionCourteEn',
        avant:
          'Three individual events on day one: target shooting accuracy, a timed slalom, and speed-challenge qualifiers.',
        apres:
          'On Saturday, each team goes through its events together: target shooting accuracy, a timed slalom, speed-challenge qualifiers and the goalie drill.',
      },
    ],
  },
  {
    groupe: 'Challenge',
    titres: ['Jour 2', 'Dimanche : finales individuelles'],
    remplacements: [
      { champ: 'titre', avant: 'Jour 2', apres: 'Dimanche : finales individuelles' },
      { champ: 'titreEn', avant: 'Day 2', apres: 'Sunday: individual finals' },
      {
        champ: 'description',
        avant:
          'Finales du Challenge « Vitesse » :\n\nLa phase finale du challenge « Vitesse » se déroule le deuxième jour. Elle se déroule pendant les 3 surfaçages de la grande glace.',
        apres:
          "Le dimanche, le challenge ne se joue plus par équipe : place aux finales individuelles, sur la petite glace, pendant les surfaçages de la grande glace. Seuls les joueurs et gardiens qualifiés la veille y participent.\n\nFinales du Challenge « Vitesse » :\n\nLa phase finale du challenge « Vitesse » se déroule le dimanche, pendant les surfaçages de la grande glace.",
      },
      {
        champ: 'description',
        avant: 'lors du Troisième surfaçage du deuxième jour au matin, vers 14:40,',
        apres: 'lors du troisième surfaçage du dimanche, vers 14:40,',
      },
      {
        champ: 'descriptionEn',
        avant:
          '"Speed" Challenge Finals:\n\nThe final phase of the "Speed" challenge takes place on the second day, during the 3 resurfacings of the main rink.',
        apres:
          'On Sunday, the challenge is no longer played by team: it is time for the individual finals, on the small rink, during the resurfacings of the main rink. Only the players and goalies who qualified the day before take part.\n\n"Speed" Challenge Finals:\n\nThe final phase of the "Speed" challenge takes place on Sunday, during the resurfacings of the main rink.',
      },
      {
        champ: 'descriptionEn',
        avant: 'during the third resurfacing on the morning of the second day, around 14:40,',
        apres: 'during the third resurfacing on Sunday, around 14:40,',
      },
      {
        champ: 'descriptionCourte',
        avant:
          'Finales du challenge vitesse (quarts, demies, finale) et fusillade des gardiens pour désigner le grand vainqueur de chaque épreuve.',
        apres:
          'Le dimanche, finales individuelles pour les qualifiés de la veille : courses du challenge vitesse (quarts, demies, finale) et fusillade des gardiens.',
      },
      {
        champ: 'descriptionCourteEn',
        avant:
          "Speed-challenge finals (quarters, semis, final) and a goalie shoot-out to crown each event's grand winner.",
        apres:
          "On Sunday, individual finals for the previous day's qualifiers: speed-challenge races (quarters, semis, final) and a goalie shoot-out.",
      },
    ],
  },
];

async function main(): Promise<void> {
  const { prisma, args } = await openGuardedClient(process.argv.slice(2));
  let anomalies = 0;
  try {
    for (const correction of CORRECTIONS) {
      const articles = await prisma.presentationArticle.findMany({
        where: { groupe: correction.groupe, titre: { in: correction.titres } },
      });
      if (articles.length !== 1) {
        console.warn(
          `⚠ « ${correction.groupe} / ${correction.titres[0]} » : ${articles.length} article(s) trouvé(s), ignoré.`,
        );
        anomalies++;
        continue;
      }
      const article = articles[0];
      const data: Partial<Record<Champ, string>> = {};
      for (const { champ, avant, apres } of correction.remplacements) {
        const courant = data[champ] ?? (article[champ] as string | null) ?? '';
        if (courant.includes(apres)) continue;
        if (!courant.includes(avant)) {
          console.warn(
            `⚠ #${article.id} ${champ} : texte attendu introuvable (« ${avant.slice(0, 60)}… »), laissé tel quel.`,
          );
          anomalies++;
          continue;
        }
        data[champ] = courant.replace(avant, apres);
      }
      const champs = Object.keys(data);
      if (champs.length === 0) {
        console.log(`#${article.id} « ${article.titre} » : déjà à jour.`);
        continue;
      }
      if (args.dryRun) {
        console.log(`[dry-run] #${article.id} « ${article.titre} » : ${champs.join(', ')}`);
        continue;
      }
      await prisma.presentationArticle.update({ where: { id: article.id }, data });
      console.log(`#${article.id} « ${article.titre} » mis à jour : ${champs.join(', ')}`);
    }
    if (anomalies > 0) console.warn(`${anomalies} anomalie(s), voir ci-dessus.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(redact(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
