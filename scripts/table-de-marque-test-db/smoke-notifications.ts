// Contrôle de la file des notifications push (ADR-010) sur le vrai MariaDB de TEST : unicité,
// ON DUPLICATE KEY, réservation, volume. Faux service push, aucun envoi réel.
//
// N'écrit rien de durable : push_abonnements et push_envois sont créées en TABLES TEMPORAIRES à
// partir de la migration. Elles masquent les vraies tables si elles existent, et disparaissent avec
// la connexion. D'où une connexion unique (connection_limit=1) : les actions « simultanées » sont
// entrelacées, mais MariaDB les exécute l'une après l'autre.
//
// Usage : npx tsx scripts/table-de-marque-test-db/smoke-notifications.ts --target=rchcu11_tournoi_test
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '@nestjs/common';
import * as dotenv from 'dotenv';
import webpush from 'web-push';
import { EnvoiPushService } from '../../src/notifications/application/services/envoi-push.service';
import type { ReponsePush } from '../../src/notifications/domain/resultat-push';
import type { AbonnementPush, Appel, ContexteAppel } from '../../src/notifications/domain/types';
import { PrismaAbonnementsRepository } from '../../src/notifications/infrastructure/prisma-abonnements.repository';
import { PrismaEnvoisRepository } from '../../src/notifications/infrastructure/prisma-envois.repository';
import { NOTIFICATIONS_MIGRATION } from './apply-migration-notifications';
import { openGuardedClient, runMain } from './guard';
import { splitSqlStatements } from './lib';
import { MIGRATIONS_DIR } from './verify-schema';

const EDITION = 1;
/** Temps de réponse simulé d'un service push, proche du réel. */
const LATENCE_PUSH_MS = 300;
const DUREE_BUT_LENT_MS = 6_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

runMain(async () => {
  dotenv.config({ path: path.resolve(__dirname, '../../.env.local'), override: false, quiet: true });
  const url = new URL(process.env.DATABASE_URL ?? 'mysql://absente');
  url.searchParams.set('connection_limit', '1');
  if (process.env.DATABASE_URL) process.env.DATABASE_URL = url.href;

  const { prisma } = await openGuardedClient(process.argv.slice(2));
  const echecs: string[] = [];
  const check = (label: string, ok: boolean, detail: unknown = '') => {
    console.log(`  [${ok ? 'OK' : 'KO'}] ${label}${ok ? '' : ` — ${JSON.stringify(detail)}`}`);
    if (!ok) echecs.push(label);
  };

  try {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, NOTIFICATIONS_MIGRATION, 'migration.sql'), 'utf8');
    for (const s of splitSqlStatements(sql)) {
      const temporaire = s.replace(/^CREATE TABLE IF NOT EXISTS/i, 'CREATE TEMPORARY TABLE');
      if (!temporaire.startsWith('CREATE TEMPORARY TABLE')) throw new Error('Instruction inattendue');
      await prisma.$executeRawUnsafe(temporaire);
    }
    // Preuve que la connexion voit bien les tables temporaires, avant la première écriture.
    const [ddl] = await prisma.$queryRawUnsafe<Record<string, string>[]>('SHOW CREATE TABLE push_envois');
    if (!/^CREATE TEMPORARY TABLE/.test(ddl['Create Table'])) throw new Error('Tables temporaires absentes : arrêt.');

    const cles = webpush.generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = cles.publicKey;
    process.env.VAPID_PRIVATE_KEY = cles.privateKey;
    process.env.VAPID_SUBJECT = 'mailto:smoke@example.test';
    delete process.env.API_READ_ONLY;
    Logger.overrideLogger(false);

    const p = prisma as any;
    const envois = new PrismaEnvoisRepository(p);
    const abonnements = new PrismaAbonnementsRepository(p);
    const recus: string[] = [];
    const reponses = new Map<string, ReponsePush>();
    let annule = false;
    /** Un appareil sur quatre répond en 8 s. */
    let lents = false;
    let butsLents = false;
    let pannesLecture = 0;
    const etat = { actif: () => Promise.resolve({ editionId: EDITION, vapid: { subject: '', ...cles } }) };
    const contextes = {
      lire: (e: Appel & { editionId: number }): Promise<ContexteAppel | null> =>
        pannesLecture-- > 0 ? Promise.reject(new Error('panne simulée')) : Promise.resolve(annule ? null : { ...e, equipeNom: 'Smoke' }),
    };
    const client = {
      envoyer: async (_v: unknown, a: AbonnementPush, _corps: string, _ttl: number, voie: string) => {
        recus.push(a.empreinte);
        if (butsLents && voie === 'ANNONCES') await pause(DUREE_BUT_LENT_MS);
        await pause(lents && Number(a.empreinte) % 4 === 0 ? 8_000 : LATENCE_PUSH_MS);
        return reponses.get(a.empreinte) ?? { statut: 201 };
      },
    };
    const instance = () => new EnvoiPushService(etat as any, envois, abonnements, contextes as any, client as any);
    const services = [instance(), instance()];

    const abonner = (n: number, taEquipeId: number) => {
      const empreinte = String(n).padStart(64, '0');
      return abonnements
        .enregistrer({ empreinte, endpoint: `https://fcm.googleapis.com/${n}`, p256dh: 'p', auth: 'a', langue: 'fr', taEquipeId, editionId: EDITION })
        .then(() => empreinte);
    };
    const appel = (taEquipeId: number, activite: number, appelAt = new Date()): Appel => ({ type: 'VESTIAIRE', activite, taEquipeId, appelAt });
    const statuts = async (activite: number) => {
      const lignes = await prisma.pushEnvoi.groupBy({ by: ['statut'], where: { activite }, _count: true });
      return Object.fromEntries(lignes.map((l) => [l.statut, l._count]));
    };
    /** Réveille les instances et attend que plus rien ne soit dû. */
    const vider = async (activite: number, ms = 10_000, cibles = services) => {
      cibles.forEach((s) => s.declencher());
      const fin = Date.now() + ms;
      while (Date.now() < fin) {
        await pause(50);
        const reste = await prisma.pushEnvoi.count({
          where: { activite, OR: [{ statut: 'EN_COURS' }, { statut: 'EN_ATTENTE', prochaineAt: { lte: new Date() } }] },
        });
        if (reste === 0) return;
      }
    };

    console.log('\nRappel après annulation, selon l’état de l’envoi :');
    const ancien = new Date(Date.now() - 300_000);
    const etats: [statut: string, code: string | null, relance: boolean][] = [
      ['ANNULE', 'APPEL_ANNULE', true], ['EN_ATTENTE', '503', true], ['ECHEC', 'EXPIRE', true],
      ['ECHEC', 'DESABONNE', true], ['ECHEC', 'ECONNREFUSED', true], ['ECHEC', '403', true], ['ECHEC', '503', true],
      ['ECHEC', 'DELAI_DEPASSE', false], ['ECHEC', 'INTERROMPU', false], ['ECHEC', 'ECONNRESET', false],
      ['ECHEC', 'ERREUR_INTERNE', false], ['ECHEC', '302', false], ['ECHEC', null, false],
      ['ENVOYE', '201', false], ['EN_COURS', null, false],
    ];
    const cas: { empreinte: string; statut: string; code: string | null; relance: boolean }[] = [];
    for (const [i, [statut, code, relance]] of etats.entries()) {
      const empreinte = await abonner(5000 + i, 50);
      cas.push({ empreinte, statut, code, relance });
      await prisma.pushEnvoi.create({
        data: {
          empreinte, editionId: EDITION, taEquipeId: 50, type: 'VESTIAIRE', activite: 50, appelAt: ancien,
          statut, dernierCode: code, tentatives: 3, prochaineAt: new Date(Date.now() + 60_000),
        },
      });
    }
    await envois.creer(EDITION, appel(50, 50));
    const apres = new Map((await prisma.pushEnvoi.findMany({ where: { activite: 50 } })).map((l) => [l.empreinte, l]));
    const inattendus = cas.filter(({ empreinte, statut, relance }) => {
      const l = apres.get(empreinte)!;
      const relancee = l.statut === 'EN_ATTENTE' && l.tentatives === 0 && l.appelAt > ancien && l.prochaineAt! <= new Date();
      const intacte = l.statut === statut && l.tentatives === 3 && l.appelAt.getTime() === ancien.getTime();
      return relance ? !relancee : !intacte;
    });
    check('seuls les envois jamais livrés sont relancés', inattendus.length === 0, inattendus);
    await envois.purger(null);
    await abonnements.purger(null);

    console.log('\nAnnonce répétée (repas), selon l’état de l’envoi :');
    // Heures à la milliseconde, comme en base.
    const midi = new Date(Date.now() - 60_000);
    const treize = new Date(Date.now() - 30_000);
    const plusTard = new Date(Date.now() + 60_000);
    const statutsRepas = ['EN_ATTENTE', 'ENVOYE', 'ECHEC', 'ANNULE', 'EN_COURS'];
    const annoncer = (appelAt: Date) => envois.annoncer(EDITION, { type: 'REPAS', activite: 70, taEquipeIds: [70, 71], appelAt });
    const parStatut = new Map<string, string>();
    for (const [i, statut] of statutsRepas.entries()) parStatut.set(await abonner(7000 + i, 70 + (i % 2)), statut);
    await abonner(7100, 72);
    await annoncer(midi);
    check('un envoi par abonné des deux équipes, aucun pour une autre', (await prisma.pushEnvoi.count()) === statutsRepas.length);
    /** Lignes relancées par une nouvelle annonce à cette heure, en repartant d'une annonce à midi. */
    const relances = async (appelAt: Date) => {
      for (const [empreinte, statut] of parStatut) {
        await prisma.pushEnvoi.updateMany({ where: { empreinte }, data: { statut, tentatives: 3, prochaineAt: plusTard, appelAt: midi } });
      }
      await annoncer(appelAt);
      const lignes = await prisma.pushEnvoi.findMany();
      const relancee = (l: (typeof lignes)[number]) =>
        l.statut === 'EN_ATTENTE' && l.tentatives === 0 && l.appelAt.getTime() === appelAt.getTime() && l.prochaineAt!.getTime() === appelAt.getTime();
      const intacte = (l: (typeof lignes)[number]) =>
        l.statut === parStatut.get(l.empreinte) && l.tentatives === 3 && l.appelAt.getTime() === midi.getTime();
      const partielles = lignes.filter((l) => !relancee(l) && !intacte(l)).length;
      return [...lignes.filter(relancee).map((l) => parStatut.get(l.empreinte)), ...Array<string>(partielles).fill('PARTIELLE')].sort().join();
    };
    const memeHeure = await relances(midi);
    check('même heure : seule l’annonce annulée est relancée', memeHeure === 'ANNULE', memeHeure);
    const autreHeure = await relances(treize);
    check('repas déplacé : tout est relancé, sauf un envoi en cours', autreHeure === 'ANNULE,ECHEC,ENVOYE,EN_ATTENTE', autreHeure);
    check('la voie des appels ne réserve jamais une annonce', (await envois.reserver('jeton-r', new Date(), plusTard, 50, 'APPELS')).length === 0);
    check('la voie des annonces les réserve', (await envois.reserver('jeton-r', new Date(), plusTard, 50, 'ANNONCES')).length === 4);
    await envois.purger(null);
    await abonnements.purger(null);

    console.log('\n200 abonnés, une seule instance, service push dégradé :');
    const abonner200 = () => prisma.pushAbonnement.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({
        empreinte: String(i).padStart(64, '0'), endpoint: `https://fcm.googleapis.com/${i}`,
        p256dh: 'p', auth: 'a', editionId: EDITION, taEquipeId: 1, langue: 'fr',
      })),
    });
    const uniques = () => recus.length === 200 && new Set(recus).size === 200;
    await abonner200();
    const seule = [instance()];
    lents = true;
    const debutLent = Date.now();
    await envois.creer(EDITION, appel(1, 60));
    await vider(60, 45_000, seule);
    const dureeLente = Date.now() - debutLent;
    lents = false;
    check(`un quart des appareils à 8 s : fini en moins de 10 s (mesuré : ${dureeLente} ms)`, uniques() && dureeLente < 10_000, [recus.length, dureeLente]);

    recus.length = 0;
    pannesLecture = 1;
    await envois.creer(EDITION, appel(1, 61));
    await vider(61, 20_000, seule);
    check('panne juste après la réservation : 200 envois, un seul par appareil', uniques() && (await statuts(61)).ENVOYE === 200, await statuts(61));

    recus.length = 0;
    // Le service push ne répond pas aux buts : leurs lots restent occupés pendant l'appel.
    await envois.annoncer(EDITION, { type: 'BUT', activite: 62, taEquipeIds: [1], appelAt: new Date() });
    butsLents = true;
    seule[0].declencher('ANNONCES');
    await pause(500);
    const butsPartis = recus.length;
    recus.length = 0;
    const debutAppel = Date.now();
    await envois.creer(EDITION, appel(1, 63));
    await vider(63, 15_000, seule);
    const dureeAppel = Date.now() - debutAppel;
    check(
      `appel pendant l’envoi de buts : 200 envoyés en moins de 10 s (mesuré : ${dureeAppel} ms)`,
      butsPartis > 0 && uniques() && (await statuts(63)).ENVOYE === 200 && (await statuts(62)).EN_COURS > 0 && dureeAppel < 10_000,
      [butsPartis, recus.length, await statuts(62), await statuts(63)],
    );
    seule[0].onModuleDestroy();
    butsLents = false;
    // Laisser finir les lots de buts en vol avant de vider les tables.
    await pause(DUREE_BUT_LENT_MS);
    await envois.purger(null);
    recus.length = 0;

    console.log('\n200 abonnés, double appel, deux instances :');
    const debut = Date.now();
    await Promise.all([envois.creer(EDITION, appel(1, 1)), envois.creer(EDITION, appel(1, 1))]);
    await vider(1);
    const duree = Date.now() - debut;
    check('200 envois, un seul par appareil', recus.length === 200 && new Set(recus).size === 200, recus.length);
    check(`moins de 10 s à ${LATENCE_PUSH_MS} ms par envoi (mesuré : ${duree} ms)`, duree < 10_000, duree);
    check('tous ENVOYE', (await statuts(1)).ENVOYE === 200, await statuts(1));

    console.log('\nRappels et annulation :');
    recus.length = 0;
    await envois.creer(EDITION, appel(1, 1));
    await vider(1);
    check('rappel après envoi : rien de plus', recus.length === 0, recus.length);

    const seul = await abonner(1001, 2);
    annule = true;
    const premier = new Date(Date.now() - 60_000);
    await envois.creer(EDITION, appel(2, 2, premier));
    await vider(2);
    check('appel annulé avant l’envoi : ANNULE, rien d’envoyé', recus.length === 0 && (await statuts(2)).ANNULE === 1, await statuts(2));
    annule = false;
    await envois.creer(EDITION, appel(2, 2));
    const relance = await prisma.pushEnvoi.findFirstOrThrow({ where: { activite: 2 } });
    check(
      'rappel : même ligne relancée avec la nouvelle heure',
      relance.statut === 'EN_ATTENTE' && relance.tentatives === 0 && relance.appelAt > premier,
      relance,
    );
    await vider(2);
    check('puis envoyée une seule fois', recus.join() === seul, recus);

    console.log('\nChangement d’équipe, échecs, abandon :');
    recus.length = 0;
    await abonner(1002, 3);
    await envois.creer(EDITION, appel(3, 3));
    await abonner(1002, 4);
    await vider(3);
    check('passé à une autre équipe avant l’envoi : non prévenu', recus.length === 0 && (await statuts(3)).ECHEC === 1, await statuts(3));

    const mort = await abonner(1003, 5);
    const passager = await abonner(1004, 5);
    reponses.set(mort, { statut: 410 }).set(passager, { statut: 503 });
    await envois.creer(EDITION, appel(5, 5));
    await vider(5);
    check('410 : abonnement supprimé', (await abonnements.trouver(mort)) === null);
    const attente = await prisma.pushEnvoi.findFirstOrThrow({ where: { activite: 5, empreinte: passager } });
    check('503 : nouvel essai programmé, abonnement gardé', attente.statut === 'EN_ATTENTE' && attente.prochaineAt! > new Date(), attente);

    recus.length = 0;
    await envois.creer(EDITION, appel(2, 6, new Date(Date.now() - 601_000)));
    await vider(6);
    check('appel de plus de 10 min : abandonné', recus.length === 0 && (await statuts(6)).ECHEC === 1, await statuts(6));

    services.forEach((s) => s.onModuleDestroy());
    console.log('\nRéservation et suppressions :');
    await envois.creer(EDITION, appel(1, 7));
    const jusqua = new Date(Date.now() + 30_000);
    const [a, b] = await Promise.all(['jeton-a', 'jeton-b'].map((j) => envois.reserver(j, new Date(), jusqua, 50, 'APPELS')));
    const ids = [...a, ...b].map((r) => r.envoi.id);
    check('deux réservations : jamais le même envoi', ids.length === 100 && new Set(ids).size === 100, ids.length);
    await envois.conclure('jeton-b', a.map((r) => r.envoi.id), { statut: 'ECHEC', code: 'x' });
    check('un autre jeton ne peut pas conclure', (await statuts(7)).EN_COURS === 100, await statuts(7));
    check('réservations expirées : abandonnées', (await envois.abandonnerInterrompus(new Date(Date.now() + 60_000))) === 100);

    await envois.creer(EDITION, { ...appel(1, 0), type: 'CHALLENGE_J1' });
    await envois.supprimerVestiaire(EDITION);
    check('planning reconfirmé : seuls les appels au vestiaire sont oubliés', (await prisma.pushEnvoi.count()) === 200);
    check('purge gardant l’édition en cours : rien', (await envois.purger(EDITION)) === 0);
    await envois.purger(null);
    await abonnements.purger(null);
    check('purge totale', (await prisma.pushEnvoi.count()) + (await prisma.pushAbonnement.count()) === 0);
  } finally {
    await prisma.$disconnect();
  }
  console.log(`\nRésultat : ${echecs.length === 0 ? 'SUCCÈS' : `ÉCHEC (${echecs.length})`}`);
  return echecs.length === 0 ? 0 : 1;
});
