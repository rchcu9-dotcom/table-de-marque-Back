import { Logger } from '@nestjs/common';
import {
  ENV_ACTIF,
  makeReserve,
  PENDANT,
  poserEnv,
  VAPID,
} from '../../__fixtures__/notifications.fixtures';
import type { EnvoiReserve } from '../../infrastructure/prisma-envois.repository';
import { EnvoiPushService, LOTS_SIMULTANES, TAILLE_LOT } from './envoi-push.service';

const T0 = PENDANT.getTime();
const plus = (s: number) => new Date(T0 + s * 1000);

function monter(...lots: EnvoiReserve[][]) {
  const etat = { actif: jest.fn().mockResolvedValue({ editionId: 3, vapid: VAPID }) };
  const envois = {
    abandonnerInterrompus: jest.fn().mockResolvedValue(0),
    reserver: jest.fn().mockImplementation(() => Promise.resolve(lots.shift() ?? [])),
    conclure: jest.fn().mockResolvedValue(undefined),
    liberer: jest.fn().mockResolvedValue(undefined),
    prochaineEcheance: jest.fn().mockResolvedValue(null),
  };
  const abonnements = { supprimer: jest.fn().mockResolvedValue(undefined) };
  const contextes = {
    lire: jest.fn().mockImplementation((e: object) =>
      Promise.resolve({ ...e, equipeNom: 'Rennes', match: { heure: '12:30', adversaire: 'Brest' } }),
    ),
  };
  const client = { envoyer: jest.fn().mockResolvedValue({ statut: 201 }) };
  const service = new EnvoiPushService(etat as any, envois as any, abonnements as any, contextes as any, client as any);
  /** Un passage complet de la file. */
  const passer = async () => {
    service.declencher();
    await jest.advanceTimersByTimeAsync(0);
  };
  const conclusions = () => envois.conclure.mock.calls.map(([, ids, c]) => [ids, c]);
  return { etat, envois, abonnements, contextes, client, service, passer, conclusions, lots };
}

describe('EnvoiPushService', () => {
  let journal: jest.SpyInstance;
  let avertir: jest.SpyInstance;
  let erreurs: jest.SpyInstance;
  beforeEach(() => {
    poserEnv(ENV_ACTIF);
    jest.useFakeTimers({ now: T0 + 1_000 });
    journal = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    avertir = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    erreurs = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    poserEnv();
  });

  it('envoie à chaque appareil dans sa langue, avec la validité restante', async () => {
    const m = monter([makeReserve(1), makeReserve(2, {}, { langue: 'en' })]);
    await m.passer();
    const envoyes = m.client.envoyer.mock.calls.map(([, a, corps, ttl]) => [a.empreinte, JSON.parse(corps).titre, ttl]);
    expect(envoyes).toEqual([
      ['empreinte-1', 'Rennes : appel au vestiaire', 599],
      ['empreinte-2', 'Rennes: called to the locker room', 599],
    ]);
    // Une seule écriture pour le même résultat, une seule lecture pour le même appel.
    expect(m.conclusions()).toEqual([[[1, 2], { statut: 'ENVOYE', code: '201', envoyeAt: new Date() }]]);
    expect(m.contextes.lire).toHaveBeenCalledTimes(1);
  });

  it('traite tous les lots dus, chacun avec son jeton et sa réservation de 30 s', async () => {
    const m = monter([makeReserve(1)], [makeReserve(2)]);
    await m.passer();
    expect(m.client.envoyer).toHaveBeenCalledTimes(2);
    const [premier, second] = m.envois.reserver.mock.calls;
    expect(premier.slice(1)).toEqual([plus(1), plus(31), TAILLE_LOT, 'APPELS']);
    expect(premier[0]).not.toBe(second[0]);
    expect(m.envois.conclure.mock.calls[0][0]).toBe(premier[0]);
  });

  it.each([
    ['passager : nouvel essai au jalon', { statut: 503 }, { statut: 'EN_ATTENTE', code: '503', prochaineAt: plus(15) }],
    ['Retry-After respecté', { statut: 429, retryAfter: '100' }, { statut: 'EN_ATTENTE', code: '429', prochaineAt: plus(101) }],
    ['Retry-After trop long', { statut: 429, retryAfter: '3600' }, { statut: 'ECHEC', code: '429' }],
    ['refus définitif', { statut: 403 }, { statut: 'ECHEC', code: '403' }],
    ['résultat inconnu : pas de doublon', { erreur: 'DELAI_DEPASSE' }, { statut: 'ECHEC', code: 'DELAI_DEPASSE' }],
  ])('échec %s', async (_cas, reponse, conclusion) => {
    const m = monter([makeReserve(1)]);
    m.client.envoyer.mockResolvedValue(reponse);
    await m.passer();
    expect(m.conclusions()).toEqual([[[1], conclusion]]);
    expect(m.abonnements.supprimer).toHaveBeenCalledWith([]);
  });

  it('410 : l’abonnement est supprimé, après la conclusion de l’envoi', async () => {
    const m = monter([makeReserve(1), makeReserve(2)]);
    m.client.envoyer.mockResolvedValueOnce({ statut: 410 });
    await m.passer();
    expect(m.abonnements.supprimer).toHaveBeenCalledWith(['empreinte-1']);
    expect(Math.max(...m.envois.conclure.mock.invocationCallOrder)).toBeLessThan(
      m.abonnements.supprimer.mock.invocationCallOrder[0],
    );
  });

  it.each([
    ['plus de 10 min après l’appel', makeReserve(1, { appelAt: new Date(T0 - 600_000) }), 'EXPIRE'],
    ['désabonné ou passé à une autre équipe', makeReserve(1, {}, null), 'DESABONNE'],
    ['adresse étrangère en base', makeReserve(1, {}, { endpoint: 'https://exemple.fr/x' }), 'ADRESSE_REFUSEE'],
  ])('n’envoie pas : %s', async (_cas, reserve, code) => {
    const m = monter([reserve]);
    await m.passer();
    expect(m.client.envoyer).not.toHaveBeenCalled();
    expect(m.conclusions()).toEqual([[[1], { statut: 'ECHEC', code }]]);
  });

  it('appel annulé avant l’envoi : ANNULE, donc relançable', async () => {
    const m = monter([makeReserve(1)]);
    m.contextes.lire.mockResolvedValue(null);
    await m.passer();
    expect(m.client.envoyer).not.toHaveBeenCalled();
    expect(m.conclusions()).toEqual([[[1], { statut: 'ANNULE', code: 'APPEL_ANNULE' }]]);
  });

  it('journal : jamais l’adresse de l’appareil', async () => {
    const m = monter([makeReserve(1)]);
    m.client.envoyer.mockResolvedValue({ statut: 410 });
    await m.passer();
    const lignes = [...journal.mock.calls, ...avertir.mock.calls].flat().join('\n');
    expect(lignes).toContain('ABONNEMENT_MORT (410)');
    expect(lignes).not.toContain('fcm.googleapis.com');
  });

  it('signale les envois interrompus par un arrêt', async () => {
    const m = monter();
    m.envois.abandonnerInterrompus.mockResolvedValue(3);
    await m.passer();
    expect(avertir).toHaveBeenCalledWith(expect.stringMatching(/^3 notification\(s\) interrompue/));
  });

  it('un appel pendant un passage : un seul passage à la fois, puis un second', async () => {
    const m = monter([makeReserve(1)]);
    let finir!: (r: object) => void;
    m.client.envoyer.mockReturnValueOnce(new Promise((r) => (finir = r)));
    await m.passer();
    m.lots.push([makeReserve(2)]);
    m.service.declencher();
    m.service.declencher();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.client.envoyer).toHaveBeenCalledTimes(1);
    finir({ statut: 201 });
    await jest.advanceTimersByTimeAsync(0);
    expect(m.client.envoyer).toHaveBeenCalledTimes(2);
  });

  it('appel arrivé pendant le calcul du réveil : repris en 50 ms, pas en 60 s', async () => {
    const m = monter();
    m.envois.prochaineEcheance.mockImplementationOnce(() => {
      m.lots.push([makeReserve(1)]);
      m.service.declencher();
      return Promise.resolve(null);
    });
    await m.passer();
    expect(m.client.envoyer).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(50);
    expect(m.client.envoyer).toHaveBeenCalledTimes(1);
  });

  it('se réveille au prochain essai, au plus tard dans 60 s', async () => {
    const m = monter();
    m.envois.prochaineEcheance.mockResolvedValueOnce(plus(15));
    await m.passer();
    await jest.advanceTimersByTimeAsync(13_999);
    expect(m.envois.reserver).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(m.envois.reserver).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(m.envois.reserver).toHaveBeenCalledTimes(3);
  });

  describe('pannes de la base', () => {
    const panne = () => new Error('panne');

    it('brève pendant la réservation : rendu puis réservé de nouveau après 250 ms, sans erreur', async () => {
      const m = monter([makeReserve(1)]);
      m.envois.reserver.mockRejectedValueOnce(panne());
      await m.passer();
      expect(m.envois.liberer.mock.calls).toEqual([[m.envois.reserver.mock.calls[0][0], plus(1)]]);
      expect(m.client.envoyer).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(250);
      expect(m.client.envoyer).toHaveBeenCalledTimes(1);
      expect(erreurs).not.toHaveBeenCalled();
    });

    it('pendant la lecture des contextes : rien n’est parti, le lot est rendu puis envoyé 5 s plus tard', async () => {
      const m = monter([makeReserve(1)]);
      m.contextes.lire.mockRejectedValueOnce(panne());
      await m.passer();
      expect(m.client.envoyer).not.toHaveBeenCalled();
      expect(m.envois.liberer.mock.calls).toEqual([[m.envois.reserver.mock.calls[0][0], plus(1)]]);

      m.lots.push([makeReserve(1)]);
      await jest.advanceTimersByTimeAsync(4_999);
      expect(m.client.envoyer).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      expect(m.client.envoyer).toHaveBeenCalledTimes(1);
    });

    it('lot impossible à rendre : second essai après 250 ms, puis erreur journalisée', async () => {
      const m = monter([makeReserve(1)]);
      m.contextes.lire.mockRejectedValueOnce(panne());
      m.envois.liberer.mockRejectedValue(panne());
      await m.passer();
      expect(m.envois.liberer).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(250);
      expect(m.envois.liberer).toHaveBeenCalledTimes(2);
      expect(erreurs).toHaveBeenCalledWith('Libération impossible : panne');
      await jest.advanceTimersByTimeAsync(5_000);
      expect(m.envois.reserver).toHaveBeenCalledTimes(2);
    });

    it('résultat enregistré au second essai', async () => {
      const m = monter([makeReserve(1)]);
      m.envois.conclure.mockRejectedValueOnce(panne());
      await m.passer();
      await jest.advanceTimersByTimeAsync(250);
      expect(m.envois.conclure).toHaveBeenCalledTimes(2);
      expect(m.client.envoyer).toHaveBeenCalledTimes(1);
      expect(erreurs).not.toHaveBeenCalled();
    });

    it('résultat impossible à enregistrer : jamais rendu ni renvoyé, le reste du lot est conclu', async () => {
      const m = monter([makeReserve(1), makeReserve(2)]);
      m.client.envoyer.mockResolvedValueOnce({ statut: 201 }).mockResolvedValueOnce({ statut: 410 });
      m.envois.conclure.mockImplementation((_jeton: string, ids: number[]) =>
        ids.includes(1) ? Promise.reject(panne()) : Promise.resolve(),
      );
      await m.passer();
      await jest.advanceTimersByTimeAsync(30_000);
      expect(m.envois.liberer).not.toHaveBeenCalled();
      expect(m.client.envoyer).toHaveBeenCalledTimes(2);
      expect(m.conclusions()).toContainEqual([[2], { statut: 'ECHEC', code: '410' }]);
      expect(m.abonnements.supprimer).toHaveBeenCalledWith(['empreinte-2']);
    });

    it('panne longue : reprises de plus en plus espacées, 60 s au plus, puis retour à 5 s', async () => {
      const m = monter();
      m.envois.reserver.mockRejectedValue(panne());
      /** Chaque passage en panne fait deux essais de réservation, à 250 ms d'écart. */
      const finirPassage = () => jest.advanceTimersByTimeAsync(250);
      await m.passer();
      await finirPassage();
      for (const [secondes, passages] of [[5, 2], [10, 3], [20, 4], [40, 5], [60, 6], [60, 7]]) {
        await jest.advanceTimersByTimeAsync(secondes * 1000 - 1);
        expect(m.envois.reserver).toHaveBeenCalledTimes(2 * (passages - 1));
        await jest.advanceTimersByTimeAsync(1);
        await finirPassage();
        expect(m.envois.reserver).toHaveBeenCalledTimes(2 * passages);
      }
      m.envois.reserver.mockResolvedValueOnce([]);
      await jest.advanceTimersByTimeAsync(60_000); // réussi, au premier essai
      expect(m.envois.reserver).toHaveBeenCalledTimes(15);
      await jest.advanceTimersByTimeAsync(60_000); // de nouveau en panne
      await finirPassage();
      expect(m.envois.reserver).toHaveBeenCalledTimes(17);
      await jest.advanceTimersByTimeAsync(5_000);
      expect(m.envois.reserver).toHaveBeenCalledTimes(18);
    });

    it('envoi hors délai : clos sans lire son contexte, même si cette lecture échoue toujours', async () => {
      const m = monter([makeReserve(1, { appelAt: new Date(T0 - 600_000) })]);
      m.contextes.lire.mockRejectedValue(panne());
      await m.passer();
      expect(m.contextes.lire).not.toHaveBeenCalled();
      expect(m.conclusions()).toEqual([[[1], { statut: 'ECHEC', code: 'EXPIRE' }]]);
    });
  });

  it('erreur inattendue pour un appareil : ERREUR_INTERNE, les autres sont envoyés', async () => {
    const m = monter([makeReserve(1), makeReserve(2)]);
    m.client.envoyer.mockRejectedValueOnce(new Error('imprévu'));
    await m.passer();
    expect(m.conclusions()).toEqual([
      [[1], { statut: 'ECHEC', code: 'ERREUR_INTERNE' }],
      [[2], { statut: 'ENVOYE', code: '201', envoyeAt: plus(1) }],
    ]);
  });

  it('service push muet : les autres lots partent et sont conclus, jamais plus de 4 en cours', async () => {
    const m = monter(...Array.from({ length: 6 }, (_, i) => [makeReserve(i + 1)]));
    const finir: (() => void)[] = [];
    m.client.envoyer.mockImplementation(() => new Promise((r) => finir.push(() => r({ statut: 201 }))));
    await m.passer();
    expect(m.client.envoyer).toHaveBeenCalledTimes(LOTS_SIMULTANES.APPELS);

    // Le premier lot reste muet, les autres libèrent leur place.
    finir[1]();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.client.envoyer).toHaveBeenCalledTimes(LOTS_SIMULTANES.APPELS + 1);
    finir[2]();
    finir[3]();
    await jest.advanceTimersByTimeAsync(0);
    finir[4]();
    finir[5]();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.conclusions().map(([ids]) => (ids as number[])[0]).sort()).toEqual([2, 3, 4, 5, 6]);
    expect(m.envois.prochaineEcheance).not.toHaveBeenCalled();

    finir[0]();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.conclusions()).toHaveLength(6);
    expect(m.envois.prochaineEcheance).toHaveBeenCalledTimes(1);
  });

  describe('deux voies', () => {
    const but = (id: number, p: object = {}) => makeReserve(id, { type: 'BUT', activite: 87, ...p });
    /** Une file de lots par voie. */
    function monterVoies(lots: Record<'APPELS' | 'ANNONCES', EnvoiReserve[][]>) {
      const m = monter();
      m.envois.reserver.mockImplementation((...args: unknown[]) =>
        Promise.resolve(lots[args[4] as 'APPELS' | 'ANNONCES'].shift() ?? []),
      );
      return m;
    }
    const laisserFaire = () => jest.advanceTimersByTimeAsync(0);

    it('annonces bloquées par un service push muet : un appel part aussitôt', async () => {
      const lots = { APPELS: [] as EnvoiReserve[][], ANNONCES: [[but(1)], [but(2)], [but(3)]] };
      const m = monterVoies(lots);
      m.client.envoyer.mockImplementation((...args: unknown[]) =>
        args[4] === 'ANNONCES' ? new Promise(() => {}) : Promise.resolve({ statut: 201 }),
      );
      m.service.declencher('ANNONCES');
      await laisserFaire();
      expect(m.client.envoyer).toHaveBeenCalledTimes(LOTS_SIMULTANES.ANNONCES);

      lots.APPELS.push([makeReserve(9)]);
      m.service.declencher('APPELS');
      await laisserFaire();
      expect(m.conclusions()).toEqual([[[9], { statut: 'ENVOYE', code: '201', envoyeAt: new Date() }]]);
    });

    it('au démarrage, les deux voies sont reprises ; les envois interrompus sont clos une seule fois', async () => {
      const m = monterVoies({ APPELS: [[makeReserve(1)]], ANNONCES: [[but(2)]] });
      m.service.onApplicationBootstrap();
      await laisserFaire();
      expect(m.client.envoyer.mock.calls.map((c) => c[4]).sort()).toEqual(['ANNONCES', 'APPELS']);
      expect(m.envois.abandonnerInterrompus).toHaveBeenCalledTimes(1);
      expect(m.envois.prochaineEcheance.mock.calls.flat().sort()).toEqual(['ANNONCES', 'APPELS']);
    });

    it('les préparations ne se chevauchent jamais, et une panne ne bloque pas l’autre voie', async () => {
      const m = monterVoies({ APPELS: [[makeReserve(1)]], ANNONCES: [] });
      let enCours = 0;
      let max = 0;
      const lots: Record<string, EnvoiReserve[][]> = { APPELS: [[makeReserve(1)]] };
      m.envois.reserver.mockImplementation(async (...args: unknown[]) => {
        max = Math.max(max, ++enCours);
        await new Promise((r) => setTimeout(r, 10));
        enCours--;
        if (args[4] === 'ANNONCES') throw new Error('panne');
        return lots.APPELS.shift() ?? [];
      });
      m.service.declencher('ANNONCES');
      m.service.declencher('APPELS');
      await jest.advanceTimersByTimeAsync(1_000);
      expect(max).toBe(1);
      expect(m.client.envoyer).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['premier essai : envoyé', 1, true, 'ENVOYE', '201'],
      ['nouvel essai, dépassé par un but plus récent : abandonné', 2, true, 'ANNULE', 'DEPASSE'],
      ['nouvel essai du dernier but : envoyé', 2, false, 'ENVOYE', '201'],
    ])('but, %s', async (_cas, tentatives, depasse, statut, code) => {
      const m = monterVoies({ APPELS: [], ANNONCES: [[but(1, { tentatives })]] });
      m.contextes.lire.mockImplementation((e: object) => Promise.resolve({ ...e, depasse }));
      m.service.declencher('ANNONCES');
      await laisserFaire();
      expect(m.conclusions()).toEqual([[[1], expect.objectContaining({ statut, code })]]);
      expect(m.client.envoyer).toHaveBeenCalledTimes(statut === 'ENVOYE' ? 1 : 0);
    });

    it('même repas prévu à deux heures : deux contextes, seule la bonne heure part', async () => {
      const repas = (id: number, appelAt: Date) => makeReserve(id, { type: 'REPAS', activite: 40, appelAt });
      const m = monterVoies({ APPELS: [], ANNONCES: [[repas(1, plus(0)), repas(2, plus(-60))]] });
      m.contextes.lire.mockImplementation((e: { appelAt: Date }) =>
        Promise.resolve(e.appelAt.getTime() === T0 ? { ...e, equipeNom: 'Rennes', heure: '12:15' } : null),
      );
      m.service.declencher('ANNONCES');
      await laisserFaire();
      expect(m.conclusions()).toEqual([
        [[1], expect.objectContaining({ statut: 'ENVOYE' })],
        [[2], { statut: 'ANNULE', code: 'APPEL_ANNULE' }],
      ]);
    });
  });

  it('fonction inactive : rien n’est réservé', async () => {
    const m = monter([makeReserve(1)]);
    m.etat.actif.mockResolvedValue(null);
    await m.passer();
    expect(m.envois.reserver).not.toHaveBeenCalled();
  });

  it.each([
    ['sans clés VAPID', () => poserEnv()],
    ['API en lecture seule', () => poserEnv({ ...ENV_ACTIF, API_READ_ONLY: 'true' })],
  ])('%s : aucune lecture en base, aucune minuterie', async (_cas, regler) => {
    regler();
    const m = monter();
    m.service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.etat.actif).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('au démarrage : signale une configuration invalide, reprend la file sinon', async () => {
    poserEnv({ VAPID_PUBLIC_KEY: 'x' });
    monter().service.onApplicationBootstrap();
    expect(avertir).toHaveBeenCalledWith(expect.stringMatching(/désactivées : VAPID_PUBLIC_KEY/));
    poserEnv(ENV_ACTIF);
    const m = monter([makeReserve(1)]);
    m.service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(m.client.envoyer).toHaveBeenCalledTimes(1);
  });

  it('arrêt : plus aucun passage', async () => {
    const m = monter();
    await m.passer();
    m.service.onModuleDestroy();
    m.service.declencher();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(m.envois.reserver).toHaveBeenCalledTimes(1);
  });
});
