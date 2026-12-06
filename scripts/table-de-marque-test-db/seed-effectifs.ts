// Génère des effectifs fictifs (14 à 16 joueurs dont 1 ou 2 gardiens) pour chaque équipe
// de ta_equipes, dans le dossier d'inscription (insc_joueurs_dossier) de l'édition la plus
// récente où l'équipe est inscrite. C'est ce que lit la table de marque
// (GET effectifs d'un match → GetEffectifsMatchUseCase).
//
// Base de TEST uniquement (garde-fou ADR-002). Idempotent : une équipe dont le dossier
// contient déjà au moins un joueur est ignorée. Tirages déterministes (graine fixe).
//
// Usage (depuis back/) :
//   npx tsx scripts/table-de-marque-test-db/seed-effectifs.ts --target=rchcu11_tournoi_test --dry-run
//   npx tsx scripts/table-de-marque-test-db/seed-effectifs.ts --target=rchcu11_tournoi_test
import { openGuardedClient, runMain } from './guard';

// mulberry32 : PRNG déterministe, pour des effectifs reproductibles.
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PRENOMS = [
  'Lucas', 'Hugo', 'Louis', 'Gabriel', 'Arthur', 'Jules', 'Adam', 'Raphaël', 'Léo', 'Maël',
  'Nathan', 'Tom', 'Noah', 'Ethan', 'Sacha', 'Paul', 'Théo', 'Mathis', 'Timéo', 'Victor',
  'Axel', 'Nolan', 'Robin', 'Baptiste', 'Clément', 'Eliott', 'Martin', 'Oscar', 'Gaspard', 'Samuel',
  'Emma', 'Jade', 'Louise', 'Alice', 'Lina', 'Chloé', 'Léa', 'Manon', 'Zoé', 'Inès',
];
const NOMS = [
  'Martin', 'Bernard', 'Thomas', 'Petit', 'Robert', 'Richard', 'Durand', 'Dubois', 'Moreau', 'Laurent',
  'Simon', 'Michel', 'Lefebvre', 'Leroy', 'Roux', 'David', 'Bertrand', 'Morel', 'Fournier', 'Girard',
  'Bonnet', 'Dupont', 'Lambert', 'Fontaine', 'Rousseau', 'Vincent', 'Muller', 'Lefèvre', 'Faure', 'André',
  'Mercier', 'Blanc', 'Guérin', 'Boyer', 'Garnier', 'Chevalier', 'François', 'Legrand', 'Gauthier', 'Garcia',
];

type JoueurGenere = {
  nom: string;
  prenom: string;
  numero: number;
  poste: 'G' | 'DEF' | 'ATT';
  anneeNaissance: number;
};

function genererEffectif(rand: () => number, annees: number[]): JoueurGenere[] {
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const taille = 14 + Math.floor(rand() * 3); // 14..16
  const nbGardiens = rand() < 0.5 ? 1 : 2;
  const nbDef = Math.round((taille - nbGardiens) * 0.4);

  const numerosLibres = Array.from({ length: 98 }, (_, i) => i + 2); // 2..99
  const tirerNumero = () => numerosLibres.splice(Math.floor(rand() * numerosLibres.length), 1)[0];
  const identites = new Set<string>();
  const identite = () => {
    for (;;) {
      const prenom = pick(PRENOMS);
      const nom = pick(NOMS);
      if (!identites.has(`${prenom} ${nom}`)) {
        identites.add(`${prenom} ${nom}`);
        return { prenom, nom };
      }
    }
  };

  const joueurs: JoueurGenere[] = [];
  for (let i = 0; i < taille; i++) {
    const poste = i < nbGardiens ? 'G' : i < nbGardiens + nbDef ? 'DEF' : 'ATT';
    // Gardien titulaire : n°1 (numéro traditionnel), le second tire au sort.
    const numero = i === 0 ? 1 : tirerNumero();
    joueurs.push({ ...identite(), numero, poste, anneeNaissance: pick(annees) });
  }
  return joueurs;
}

runMain(async () => {
  const { prisma, args } = await openGuardedClient(process.argv.slice(2));
  try {
    const equipes = await prisma.taEquipe.findMany({
      select: { id: true, equipe: true, equipeRefId: true },
      orderBy: { id: 'asc' },
    });

    let crees = 0;
    let ignorees = 0;
    for (const eq of equipes) {
      const label = `#${eq.id} ${eq.equipe}`;
      if (!eq.equipeRefId) {
        console.log(`  IGNORÉE ${label} : pas d'EQUIPE_REF_ID`);
        ignorees++;
        continue;
      }
      const inscription = await prisma.inscInscription.findFirst({
        where: { equipeRefId: eq.equipeRefId, statut: { notIn: ['LISTE_ATTENTE', 'REFUSEE'] } },
        orderBy: { editionId: 'desc' },
        select: { id: true, editionId: true, dossier: { select: { id: true, _count: { select: { joueurs: true } } } } },
      });
      if (!inscription) {
        console.log(`  IGNORÉE ${label} : aucune inscription retenue`);
        ignorees++;
        continue;
      }
      if ((inscription.dossier?._count.joueurs ?? 0) > 0) {
        console.log(`  IGNORÉE ${label} : dossier déjà pourvu (${inscription.dossier!._count.joueurs} joueurs)`);
        ignorees++;
        continue;
      }

      const anneesConfig = (
        await prisma.inscEditionAnneeAge.findMany({
          where: { editionId: inscription.editionId },
          select: { annee: true },
        })
      ).map((a) => a.annee);
      if (anneesConfig.length === 0) throw new Error(`Aucune année d'âge configurée pour l'édition ${inscription.editionId}`);
      // Années réalistes pour un U11 : les 2 années centrales de la liste configurée
      // (ex. 2015-2018 → 2016, 2017), toutes validées par AnneeAgeValidationService.
      const tri = [...anneesConfig].sort();
      const annees = tri.length > 2 ? tri.slice(1, 3) : tri;

      const joueurs = genererEffectif(prng(eq.id * 7919), annees);
      const nbG = joueurs.filter((x) => x.poste === 'G').length;
      console.log(
        `  ${args.dryRun ? 'À CRÉER' : 'CRÉÉ'} ${label} (édition ${inscription.editionId}) : ${joueurs.length} joueurs dont ${nbG} gardien(s)`,
      );
      if (args.dryRun) continue;

      await prisma.$transaction(async (tx) => {
        const dossier =
          inscription.dossier ??
          (await tx.inscDossier.create({ data: { inscriptionId: inscription.id }, select: { id: true } }));
        await tx.inscJoueurDossier.createMany({
          data: joueurs.map((x) => ({ ...x, dossierId: dossier.id })),
        });
      });
      crees++;
    }
    console.log(`\nTerminé : ${crees} effectif(s) créé(s), ${ignorees} équipe(s) ignorée(s)${args.dryRun ? ' (dry-run, rien écrit)' : ''}.`);
  } finally {
    await prisma.$disconnect();
  }
});
