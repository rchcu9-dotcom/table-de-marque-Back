import { Logger } from '@nestjs/common';
import {
  a,
  ENV_WEBHOOK,
  LigneMemoire,
  makeLigne,
  makePrismaMemoire,
  poserEnv,
  T0,
} from '../__fixtures__/evenements.memoire';
import type { ResultatEnvoi } from '../infrastructure/client-webhook';
import { PrismaEvenementsRepository } from '../infrastructure/prisma-evenements.repository';
import { EnvoiWebhookService } from './envoi-webhook.service';

const OK: ResultatEnvoi = { ok: true, detail: 'HTTP 204' };
const KO: ResultatEnvoi = { ok: false, detail: 'HTTP 500' };
const enAttente = (id: number, over: Partial<LigneMemoire> = {}) =>
  makeLigne({
    id,
    envoiStatut: 'EN_ATTENTE',
    envoiProchaineAt: T0,
    ...over,
  });

describe('EnvoiWebhookService (horloge simulée)', () => {
  let services: EnvoiWebhookService[];
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ now: T0 });
    poserEnv(ENV_WEBHOOK);
    services = [];
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => {
    services.forEach((s) => s.onModuleDestroy());
    jest.useRealTimers();
    jest.restoreAllMocks();
    poserEnv();
  });

  function make(
    initiales: LigneMemoire[],
    reponse = () => Promise.resolve(OK),
  ) {
    const memoire = makePrismaMemoire(initiales);
    const envoyer = jest.fn((..._: unknown[]) => reponse());
    const instance = () => {
      const s = new EnvoiWebhookService(
        new PrismaEvenementsRepository(memoire.prisma as any),
        { envoyer } as any,
      );
      services.push(s);
      return s;
    };
    const idsEnvoyes = () => envoyer.mock.calls.map((c) => c[1]);
    return { ...memoire, envoyer, instance, idsEnvoyes, service: instance() };
  }
  const avancer = (ms: number) => jest.advanceTimersByTimeAsync(ms);

  it('envoie le corps v1 avec la configuration, puis marque ENVOYE', async () => {
    const { service, envoyer, lignes } = make([enAttente(1)]);
    service.declencher();
    await avancer(0);

    expect(envoyer).toHaveBeenCalledTimes(1);
    const [config, id, corps] = envoyer.mock.calls[0];
    expect(config).toMatchObject({ url: ENV_WEBHOOK.EVENEMENTS_WEBHOOK_URL });
    expect(id).toBe(1);
    expect(JSON.parse(corps as string)).toMatchObject({ id: 1, version: 1 });
    expect(lignes[0]).toMatchObject({
      envoiStatut: 'ENVOYE',
      envoiTentatives: 1,
      envoiProchaineAt: null,
      envoyeAt: T0,
    });
    await avancer(120_000);
    expect(envoyer).toHaveBeenCalledTimes(1);
  });

  it('critère 11 : declencher() rend la main sans attendre un destinataire muet', () => {
    const { service } = make(
      [enAttente(1)],
      () => new Promise(() => undefined),
    );
    expect(service.declencher()).toBeUndefined();
  });

  it('critère 11 : relances à 5 s, 30 s, 2 min, 10 min, 30 min, puis échec définitif', async () => {
    const instants: number[] = [];
    const { service, lignes } = make([enAttente(1)], () => {
      instants.push((Date.now() - T0.getTime()) / 1000);
      return Promise.resolve(KO);
    });
    service.declencher();
    await avancer(3 * 3600_000);

    const ecarts = instants.slice(1).map((t, i) => Math.round(t - instants[i]));
    expect(ecarts).toEqual([5, 30, 120, 600, 1800]);
    expect(lignes[0]).toMatchObject({
      envoiStatut: 'ECHEC',
      envoiTentatives: 6,
      envoiProchaineAt: null,
      envoyeAt: null,
    });
    expect(warn).toHaveBeenLastCalledWith(
      expect.stringContaining('6/6 en échec (HTTP 500), échec définitif'),
    );
  });

  it('les logs ne contiennent ni URL, ni jeton, ni secret', async () => {
    const { service } = make([enAttente(1)], () => Promise.resolve(KO));
    service.declencher();
    await avancer(0);
    const logs = JSON.stringify(warn.mock.calls);
    expect(logs).toContain('HTTP 500');
    for (const valeur of Object.values(ENV_WEBHOOK)) {
      expect(logs).not.toContain(valeur);
    }
  });

  it('critère 12 : après un redémarrage, la relance en attente part à son échéance', async () => {
    const { instance, envoyer, lignes } = make([
      enAttente(1, { envoiTentatives: 3, envoiProchaineAt: a(20) }),
    ]);
    instance().onApplicationBootstrap();
    await avancer(19_000);
    expect(envoyer).not.toHaveBeenCalled();
    await avancer(2_000);
    expect(lignes[0]).toMatchObject({
      envoiStatut: 'ENVOYE',
      envoiTentatives: 4,
    });
  });

  it('instance tuée pendant un envoi : repris après 30 s de réservation', async () => {
    let premier = true;
    const { service, instance, envoyer, lignes } = make([enAttente(1)], () => {
      if (!premier) return Promise.resolve(OK);
      premier = false;
      return new Promise(() => undefined);
    });
    service.declencher();
    await avancer(0);
    service.onModuleDestroy();

    instance().onApplicationBootstrap();
    await avancer(29_000);
    expect(envoyer).toHaveBeenCalledTimes(1);
    await avancer(2_000);
    expect(envoyer).toHaveBeenCalledTimes(2);
    expect(lignes[0].envoiStatut).toBe('ENVOYE');
  });

  it('instance tuée pendant la 6e tentative : échec définitif, sans 7e envoi', async () => {
    const { service, envoyer, lignes } = make([
      enAttente(1, { envoiTentatives: 6 }),
    ]);
    service.declencher();
    await avancer(0);
    expect(envoyer).not.toHaveBeenCalled();
    expect(lignes[0].envoiStatut).toBe('ECHEC');
  });

  it('deux instances : chaque événement est envoyé une seule fois', async () => {
    const { service, instance, idsEnvoyes, lignes } = make(
      [1, 2, 3, 4, 5, 6, 7].map((id) => enAttente(id)),
    );
    const autre = instance();
    service.declencher();
    autre.declencher();
    await avancer(1_000);
    expect(idsEnvoyes().sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(lignes.every((l) => l.envoiTentatives === 1)).toBe(true);
  });

  it('une réponse arrivée après la réservation n’écrase pas l’envoi repris ailleurs', async () => {
    let finir: (r: ResultatEnvoi) => void = () => undefined;
    const { service, lignes } = make(
      [enAttente(1)],
      () => new Promise((r) => (finir = r)),
    );
    service.declencher();
    await avancer(0);
    // Une autre instance a repris la ligne après l'expiration.
    Object.assign(lignes[0], { envoiProchaineAt: a(90), envoiTentatives: 2 });
    finir(KO);
    await avancer(0);
    expect(lignes[0]).toMatchObject({
      envoiStatut: 'EN_ATTENTE',
      envoiProchaineAt: a(90),
    });
  });

  it('les nouveaux événements passent avant les relances', async () => {
    const { service, idsEnvoyes } = make([
      ...[1, 2, 3, 4, 5].map((id) => enAttente(id, { envoiTentatives: 2 })),
      enAttente(9),
    ]);
    service.declencher();
    await avancer(0);
    expect(idsEnvoyes()[0]).toBe(9);
  });

  it('jamais plus de cinq envois simultanés', async () => {
    let enCours = 0;
    let max = 0;
    const { service, envoyer } = make(
      Array.from({ length: 12 }, (_, i) => enAttente(i + 1)),
      async () => {
        max = Math.max(max, ++enCours);
        await new Promise((r) => setTimeout(r, 100));
        enCours--;
        return OK;
      },
    );
    service.declencher();
    await avancer(1_000);
    expect(envoyer).toHaveBeenCalledTimes(12);
    expect(max).toBe(5);
  });

  it('événement enregistré pendant un envoi : traité aussitôt après', async () => {
    const { service, prisma, idsEnvoyes } = make([enAttente(1)], async () => {
      await new Promise((r) => setTimeout(r, 1_000));
      return OK;
    });
    service.declencher();
    await avancer(500);
    await prisma.matchEvenement.create({ data: enAttente(2) });
    service.declencher();
    await avancer(600);
    expect(idsEnvoyes()).toEqual([1, 2]);
  });

  it('critère 13 : webhook inactif, aucune requête ni minuterie', async () => {
    poserEnv();
    const { service, prisma, envoyer } = make([enAttente(1)]);
    service.onApplicationBootstrap();
    service.declencher();
    await avancer(120_000);
    expect(prisma.matchEvenement.findMany).not.toHaveBeenCalled();
    expect(prisma.matchEvenement.findFirst).not.toHaveBeenCalled();
    expect(envoyer).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('un événement enregistré webhook inactif n’est pas envoyé après activation', async () => {
    const { service, envoyer } = make([makeLigne({ id: 1 })]);
    service.onApplicationBootstrap();
    await avancer(60_000);
    expect(envoyer).not.toHaveBeenCalled();
  });

  it('configuration incomplète : avertissement au démarrage, sans exception', () => {
    poserEnv({ EVENEMENTS_WEBHOOK_URL: 'https://films.example.test/hook' });
    const { service } = make([]);
    expect(() => service.onApplicationBootstrap()).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('EVENEMENTS_WEBHOOK_SECRET absent'),
    );
  });

  it('base en panne : erreur journalisée, reprise au réveil suivant', async () => {
    const { service, prisma, lignes } = make([enAttente(1)]);
    prisma.matchEvenement.findMany.mockRejectedValueOnce(new Error('panne'));
    prisma.matchEvenement.findFirst.mockRejectedValueOnce(new Error('panne'));
    service.declencher();
    await avancer(0);
    expect(error).toHaveBeenCalledTimes(2);
    await avancer(30_000);
    expect(lignes[0].envoiStatut).toBe('ENVOYE');
  });

  it('arrêt du module : plus aucun réveil', async () => {
    const { service } = make([]);
    service.declencher();
    await avancer(0);
    expect(jest.getTimerCount()).toBe(1);
    service.onModuleDestroy();
    service.declencher();
    expect(jest.getTimerCount()).toBe(0);
  });
});
