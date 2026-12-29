// Contrôle du journal des événements et du webhook (ADR-009) sur la base de TEST, avec les
// vraies classes : ce que des mocks ne peuvent pas prouver (transactions, verrous, réservation).
// Faux match n° 990001, destinataire HTTP local. Ne supprime que ce qu'il a créé.
//
// Usage : npx tsx scripts/table-de-marque-test-db/smoke-evenements.ts --target=rchcu11_tournoi_test
import { createHmac } from 'crypto';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { Logger } from '@nestjs/common';
import { openGuardedClient, runMain } from './guard';
import { EnvoiWebhookService } from '../../src/evenements/application/envoi-webhook.service';
import { LireEvenementsUseCase } from '../../src/evenements/application/lire-evenements.usecase';
import { ClientWebhook } from '../../src/evenements/infrastructure/client-webhook';
import { JournalEvenementsFactory } from '../../src/evenements/infrastructure/journal-evenements.factory';
import { PrismaEvenementsRepository } from '../../src/evenements/infrastructure/prisma-evenements.repository';
import { PrismaPlanningMatchWriter } from '../../src/planning/infrastructure/persistence/prisma-planning-match-writer.repository';
import { evenementBut } from '../../src/table-de-marque/application/services/evenements-journal';
import { MatchLiveEtatService } from '../../src/table-de-marque/application/services/match-live-etat.service';
import { AjouterButUseCase } from '../../src/table-de-marque/application/use-cases/ajouter-but.usecase';
import { AnnoncerMatchUseCase } from '../../src/table-de-marque/application/use-cases/annoncer-match.usecase';
import { DemarrerMatchUseCase } from '../../src/table-de-marque/application/use-cases/demarrer-match.usecase';
import { PauserMatchUseCase } from '../../src/table-de-marque/application/use-cases/pauser-match.usecase';
import { SupprimerButUseCase } from '../../src/table-de-marque/application/use-cases/supprimer-but.usecase';
import { TerminerMatchUseCase } from '../../src/table-de-marque/application/use-cases/terminer-match.usecase';
import { PrismaMatchLiveRepository } from '../../src/table-de-marque/infrastructure/persistence/prisma-match-live.repository';
import { PrismaTransactionMatch } from '../../src/table-de-marque/infrastructure/persistence/prisma-transaction-match';
import { ResultatTransactionRepository } from '../../src/table-de-marque/validation/infrastructure/resultat-transaction.repository';

const NUM = 990001;
const SECRET = 'secret-de-smoke';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

runMain(async () => {
  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const echecs: string[] = [];
  const check = (label: string, ok: boolean, detail: unknown = '') => {
    console.log(`  [${ok ? 'OK' : 'KO'}] ${label}${ok ? '' : ` — ${JSON.stringify(detail)}`}`);
    if (!ok) echecs.push(label);
  };
  const ou = { where: { numMatch: NUM } };
  const compter = async () => ({
    live: await prisma.matchLive.count(ou),
    buts: await prisma.matchBut.count(ou),
    audit: await prisma.matchLiveAudit.count(ou),
    evenements: await prisma.matchEvenement.count(ou),
    taMatch: await prisma.taMatch.count(ou),
  });

  // Rien d'existant ne doit être touché : numéro libre, et aucun envoi réel que nos
  // instances prendraient en charge vers le destinataire local.
  const initial = await compter();
  const envoisReels = await prisma.matchEvenement.count({ where: { envoiStatut: 'EN_ATTENTE' } });
  const joueur = await prisma.inscJoueurDossier.findFirst({ select: { id: true } });
  if (Object.values(initial).some((n) => n > 0) || envoisReels > 0 || !joueur) {
    console.error(`\nNON EXÉCUTABLE : match ${NUM} déjà présent, envois en attente (${envoisReels}) ou aucun joueur.`);
    await prisma.$disconnect();
    return 2;
  }

  const recus: { id: number; valide: boolean }[] = [];
  let repondre = (res: http.ServerResponse): void => void res.writeHead(204).end();
  const serveur = http.createServer((req, res) => {
    let corps = '';
    req.setEncoding('utf8');
    req.on('data', (d: string) => (corps += d));
    req.on('end', () => {
      const h = req.headers;
      const attendue = createHmac('sha256', SECRET).update(`${String(h['x-rchc-horodatage'])}.${corps}`).digest('hex');
      recus.push({ id: Number(h['x-rchc-evenement-id']), valide: h['x-rchc-signature'] === `sha256=${attendue}` });
      repondre(res);
    });
  });
  await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/hook`;
  process.env.EVENEMENTS_WEBHOOK_URL = url;
  process.env.EVENEMENTS_WEBHOOK_TOKEN = 'jeton-de-smoke';
  process.env.EVENEMENTS_WEBHOOK_SECRET = SECRET;
  Logger.overrideLogger(false);

  const p = prisma as any;
  const repo = new PrismaEvenementsRepository(p);
  const client = new ClientWebhook();
  const envoi = new EnvoiWebhookService(repo, client);
  const autreInstance = new EnvoiWebhookService(repo, client);
  const journal = new JournalEvenementsFactory();
  const transaction = new PrismaTransactionMatch(p, journal, envoi);
  const etats = new MatchLiveEtatService();
  const stream = { emit: () => undefined } as any;
  const evenements = () => prisma.matchEvenement.findMany({ ...ou, orderBy: { id: 'asc' } });
  const attendre = async (condition: () => Promise<boolean>, ms = 8_000) => {
    const fin = Date.now() + ms;
    while (Date.now() < fin) {
      if (await condition()) return true;
      await pause(100);
    }
    return false;
  };

  try {
    console.log('\nActions simultanées et annulation :');
    const annonces = await Promise.allSettled(
      [1, 2].map(() => new AnnoncerMatchUseCase(transaction, etats, stream).execute(NUM)),
    );
    check('double annonce simultanée : une seule réussit', annonces.filter((r) => r.status === 'fulfilled').length === 1);
    const departs = await Promise.allSettled(
      [1, 2].map(() => new DemarrerMatchUseCase(transaction, etats, stream).execute(NUM)),
    );
    check('double démarrage simultané : un seul réussit', departs.filter((r) => r.status === 'fulfilled').length === 1);
    await pause(2_100);
    await new PauserMatchUseCase(transaction, etats, stream).execute(NUM);

    const avant = { ...(await compter()), live: await prisma.matchLive.findUnique(ou) };
    const panne = await transaction
      .executer(NUM, async (ctx) => {
        await ctx.buts.create({ numMatch: NUM, equipeId: 1, buteurId: joueur.id, tempsJeuSecondes: 1 });
        const live = await ctx.matchLive.recomputeScore(NUM);
        // Score null : refusé par le journal, après l'écriture du but.
        await ctx.journal.enregistrer({
          type: 'CHRONO_CORRIGE',
          numMatch: NUM,
          survenuAt: new Date(),
          tempsJeuSecondes: live.tempsEcouleSecondes,
          score: { equipe1: null as unknown as number, equipe2: 0 },
        });
      })
      .then(() => false, () => true);
    const apres = { ...(await compter()), live: await prisma.matchLive.findUnique(ou) };
    check('critère 2 : journal en échec, but et score annulés', panne && JSON.stringify(avant) === JSON.stringify(apres));

    console.log('\nSaisie chrono en marche :');
    // Règles et contrôles neutralisés (pas de feuille de match) : seuls l'état et le verrou comptent ici.
    const ajouterBut = new AjouterButUseCase(
      new PrismaMatchLiveRepository(p),
      stream,
      { getRegles: async () => ({}) } as any,
      { verifierBut: async () => undefined } as any,
      transaction,
      { signaler: () => undefined } as any,
    );
    const dto = { equipeId: 1, buteurId: joueur.id, tempsJeuSecondes: 3 };
    const reprise = await new DemarrerMatchUseCase(transaction, etats, stream).execute(NUM);
    await pause(1_300);
    await ajouterBut.execute(NUM, dto);
    const pendant = (await prisma.matchLive.findUnique(ou))!;
    check(
      'but saisi chrono en marche : état et chrono intacts',
      pendant.etat === 'EN_COURS' &&
        pendant.chronoEnCours &&
        pendant.tempsEcouleSecondes === reprise.tempsEcouleSecondes &&
        pendant.chronoDerniereMajAt?.getTime() === reprise.chronoDerniereMajAt?.getTime(),
      pendant,
    );
    const ensemble = await Promise.allSettled([
      ajouterBut.execute(NUM, dto),
      new PauserMatchUseCase(transaction, etats, stream).execute(NUM),
      ajouterBut.execute(NUM, dto),
    ]);
    const final = (await prisma.matchLive.findUnique(ou))!;
    check(
      'deux buts et une pause simultanés : tous réussissent, chrono arrêté',
      ensemble.every((r) => r.status === 'fulfilled') &&
        final.etat === 'EN_PAUSE' &&
        !final.chronoEnCours &&
        final.tempsEcouleSecondes >= 3 &&
        (await prisma.matchBut.count(ou)) === 3,
      { ensemble, final },
    );
    const enMarche = (await evenements()).filter((l) => l.type === 'BUT_AJOUTE');
    check(
      'ces trois buts ont une heure réelle (CHRONO)',
      enMarche.length === 3 && enMarche.every((l) => l.precisionHeure === 'CHRONO'),
      enMarche,
    );

    console.log('\nHeure réelle, validation, réouverture :');
    const but = await transaction.executer(NUM, async (ctx) => {
      const cree = await ctx.buts.create({ numMatch: NUM, equipeId: 1, buteurId: joueur.id, tempsJeuSecondes: 1 });
      await ctx.journal.enregistrer(evenementBut('BUT_AJOUTE', cree, await ctx.matchLive.recomputeScore(NUM)));
      return cree;
    });
    await new SupprimerButUseCase(stream, transaction).execute(NUM, but.id);
    await new TerminerMatchUseCase(transaction, etats, stream).execute(NUM);

    // UPDATE sur TA_MATCHS sans effet : le numéro n'y existe pas (vérifié au départ).
    const resultat = new ResultatTransactionRepository(p, new PrismaPlanningMatchWriter(p), {} as any, journal, envoi);
    const cmd = { numMatch: NUM, initiales: 'QA', vainqueurTabEquipeId: null, utilisateurId: null };
    const validations = await Promise.allSettled([resultat.valider(cmd), resultat.valider(cmd)]);
    check('double validation simultanée : une seule réussit', validations.filter((r) => r.status === 'fulfilled').length === 1);
    await resultat.rouvrir({ numMatch: NUM, motif: 'smoke', utilisateurId: null, slots: [] });

    const lignes = await evenements();
    const types = lignes.map((l) => l.type);
    // Positions 5 à 7 : les trois actions simultanées, dans un ordre quelconque.
    types.splice(5, 3, ...types.slice(5, 8).sort());
    check(
      'un événement par action réussie, dans l’ordre',
      types.join() ===
        'MATCH_ANNONCE,CHRONO_DEMARRE,CHRONO_ARRETE,CHRONO_DEMARRE,BUT_AJOUTE,' +
          'BUT_AJOUTE,BUT_AJOUTE,CHRONO_ARRETE,BUT_AJOUTE,BUT_SUPPRIME,MATCH_TERMINE,RESULTAT_VALIDE,RESULTAT_ROUVERT',
      types,
    );
    const depart = lignes.find((l) => l.type === 'CHRONO_DEMARRE')!;
    const ajout = lignes.find((l) => l.type === 'BUT_AJOUTE' && l.tempsJeuSecondes === 1)!;
    check(
      'but à 1 s de jeu : daté 1 s après le démarrage (CHRONO)',
      ajout.precisionHeure === 'CHRONO' && ajout.survenuAt.getTime() - depart.survenuAt.getTime() === 1_000,
      ajout,
    );
    check('ni initiales ni motif dans le journal', !/smoke|"QA"/.test(JSON.stringify(lignes)));

    console.log('\nEnvoi au webhook :');
    const tousEnvoyes = async () => (await evenements()).every((l) => l.envoiStatut === 'ENVOYE');
    check('tous les événements reçus et marqués ENVOYE', await attendre(tousEnvoyes));
    check('signatures valides, une réception par événement', recus.every((r) => r.valide) && recus.length === lignes.length, recus);

    // Deux instances sur le même lot.
    envoi.onModuleDestroy();
    recus.length = 0;
    await prisma.matchEvenement.updateMany({
      ...ou,
      data: { envoiStatut: 'EN_ATTENTE', envoiTentatives: 0, envoiProchaineAt: new Date(), envoyeAt: null },
    });
    const troisieme = new EnvoiWebhookService(repo, client);
    autreInstance.declencher();
    troisieme.declencher();
    await attendre(tousEnvoyes);
    autreInstance.onModuleDestroy();
    troisieme.onModuleDestroy();
    check('deux instances : chaque événement envoyé une seule fois', new Set(recus.map((r) => r.id)).size === lignes.length && recus.length === lignes.length, recus);

    const config = { url, jeton: 'j', secret: SECRET };
    repondre = (res) => void res.writeHead(302, { Location: url }).end();
    check('redirection non suivie : échec', (await client.envoyer(config, 1, '{}')).detail === 'HTTP 302');
    repondre = () => undefined;
    const debut = Date.now();
    const muet = await client.envoyer(config, 1, '{}');
    const duree = Date.now() - debut;
    check('destinataire muet : échec après 5 s', muet.detail === 'TimeoutError' && duree >= 4_900 && duree < 6_500, { muet, duree });

    console.log('\nLecture et curseur :');
    const page = await new LireEvenementsUseCase(repo).execute({ numMatch: NUM });
    check('API : tous les événements, dans l’ordre', page.evenements.map((e) => e.id).join() === lignes.map((l) => l.id).join());
    // Même opération que la purge de saison, limitée à nos lignes.
    await prisma.matchEvenement.deleteMany(ou);
    await transaction.executer(NUM, (ctx) =>
      ctx.journal.enregistrer({
        type: 'MATCH_ANNONCE',
        numMatch: NUM,
        survenuAt: new Date(),
        tempsJeuSecondes: null,
        score: { equipe1: 0, equipe2: 0 },
      }),
    );
    check('après suppression, les id continuent de croître', (await evenements())[0].id > lignes[lignes.length - 1].id);
  } finally {
    envoi.onModuleDestroy();
    autreInstance.onModuleDestroy();
    serveur.closeAllConnections();
    serveur.close();
    await prisma.matchEvenement.deleteMany(ou);
    await prisma.matchLiveAudit.deleteMany(ou);
    await prisma.matchBut.deleteMany(ou);
    await prisma.matchLive.deleteMany(ou);
    check('nettoyage : aucune ligne restante', JSON.stringify(await compter()) === JSON.stringify(initial));
    await prisma.$disconnect();
  }

  console.log(`\nRésultat : ${echecs.length === 0 ? 'CONTRÔLES OK' : `${echecs.length} contrôle(s) en échec`}`);
  return echecs.length === 0 ? 0 : 1;
});
