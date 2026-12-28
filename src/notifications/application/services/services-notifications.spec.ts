import { Logger } from '@nestjs/common';
import {
  ENV_ACTIF,
  FIN,
  makeEdition,
  PENDANT,
  poserEnv,
  VAPID,
} from '../../__fixtures__/notifications.fixtures';
import type { Appel } from '../../domain/types';
import { decrireErreur } from './decrire-erreur';
import { EtatNotificationsService } from './etat-notifications.service';
import { IdentiteEquipeService } from './identite-equipe.service';
import { NettoyagePushService } from './nettoyage-push.service';
import { NotifierAppelService } from './notifier-appel.service';

const makeReader = (edition: ReturnType<typeof makeEdition> | null = makeEdition()) => ({
  tablesPresentes: jest.fn().mockResolvedValue(true),
  editionActive: jest.fn().mockResolvedValue(edition),
});
let erreurs: jest.SpyInstance;

beforeEach(() => {
  poserEnv(ENV_ACTIF);
  erreurs = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  jest.spyOn(Logger.prototype, 'log').mockImplementation();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  poserEnv();
});

describe('EtatNotificationsService', () => {
  const actif = (reader = makeReader(), quand = PENDANT) =>
    new EtatNotificationsService(reader as any).actif(quand);

  it('actif pendant le tournoi, et avant si le planning est public', async () => {
    await expect(actif()).resolves.toEqual({ editionId: 3, vapid: VAPID });
    const publiee = makeReader(makeEdition({ etape: 'CLOTUREE' }));
    await expect(actif(publiee, new Date('2027-05-01'))).resolves.not.toBeNull();
  });

  it.each([
    ['aucune édition', null],
    ['planning non public', makeEdition({ etape: 'CLOTUREE', affichagePlanningPublic: false })],
    ['inscriptions ouvertes', makeEdition({ etape: 'INSCRIPTIONS_OUVERTES' })],
    ['aucun jour configuré', makeEdition({ jours: [] })],
  ])('inactif : %s', async (_cas, edition) => {
    await expect(actif(makeReader(edition))).resolves.toBeNull();
  });

  it('inactif à partir du lendemain 6 h', async () => {
    await expect(actif(makeReader(), new Date(FIN.getTime() - 1))).resolves.not.toBeNull();
    await expect(actif(makeReader(), FIN)).resolves.toBeNull();
  });

  it('inactif sans les tables, sans lire l’édition', async () => {
    const reader = makeReader();
    reader.tablesPresentes.mockResolvedValue(false);
    await expect(actif(reader)).resolves.toBeNull();
    expect(reader.editionActive).not.toHaveBeenCalled();
  });

  it('sans clés VAPID : aucune lecture en base', async () => {
    poserEnv();
    const reader = makeReader();
    await expect(actif(reader)).resolves.toBeNull();
    expect(reader.tablesPresentes).not.toHaveBeenCalled();
  });

  it('édition relue au plus toutes les 30 s', async () => {
    const reader = makeReader();
    const service = new EtatNotificationsService(reader as any);
    await service.actif(PENDANT);
    await service.actif(new Date(PENDANT.getTime() + 29_999));
    expect(reader.editionActive).toHaveBeenCalledTimes(1);
    await service.actif(new Date(PENDANT.getTime() + 30_000));
    expect(reader.editionActive).toHaveBeenCalledTimes(2);
  });
});

describe('IdentiteEquipeService', () => {
  const service = (
    publics = [{ nom: 'Méribel', id: 11 }, { nom: 'Fantôme', id: 99 }],
    equipes = [{ nom: 'MERIBEL HC', id: 11 }, { nom: 'Brest', id: 10 }],
  ) =>
    new IdentiteEquipeService({
      nomsPublics: jest.fn().mockResolvedValue(publics),
      equipes: jest.fn().mockResolvedValue(equipes),
    } as any);

  it.each([
    ['nom public', 'Méribel', 11],
    ['sans tenir compte de la casse', ' MÉRIBEL ', 11],
    ['nom de ta_equipes en repli', 'brest', 10],
    ['équipe inconnue', 'Lyon', null],
    ['nom public sans équipe', 'Fantôme', null],
    ['place non attribuée', 'A1', null],
    ['vide', '  ', null],
  ])('versNumero : %s', async (_cas, nom, attendu) => {
    await expect(service().versNumero(nom)).resolves.toBe(attendu);
  });

  it('versNom : nom public, sinon ta_equipes, sinon null', async () => {
    await expect(service().versNom(11)).resolves.toBe('Méribel');
    await expect(service().versNom(10)).resolves.toBe('Brest');
    await expect(service().versNom(99)).resolves.toBeNull();
  });
});

describe('NotifierAppelService', () => {
  const APPEL: Appel = { type: 'VESTIAIRE', activite: 12, taEquipeId: 11, appelAt: PENDANT };
  const laisserFaire = () => new Promise((r) => setImmediate(r));
  function monter(actif: object | null = { editionId: 3, vapid: VAPID }) {
    const etat = { actif: jest.fn().mockResolvedValue(actif) };
    const envois = { creer: jest.fn().mockResolvedValue(undefined) };
    const envoi = { declencher: jest.fn() };
    return { etat, envois, envoi, service: new NotifierAppelService(etat as any, envois as any, envoi as any) };
  }

  it('crée les envois puis réveille la file, sans faire attendre l’appelant', async () => {
    const { service, envois, envoi } = monter();
    expect(service.signaler(APPEL)).toBeUndefined();
    expect(envois.creer).not.toHaveBeenCalled();
    await laisserFaire();
    expect(envois.creer).toHaveBeenCalledWith(3, APPEL);
    expect(envoi.declencher).toHaveBeenCalledTimes(1);
  });

  it('fonction inactive ou API en lecture seule : rien', async () => {
    const inactif = monter(null);
    inactif.service.signaler(APPEL);
    process.env.API_READ_ONLY = 'true';
    const lecture = monter();
    lecture.service.signaler(APPEL);
    await laisserFaire();
    expect(inactif.envois.creer).not.toHaveBeenCalled();
    expect(lecture.envois.creer).not.toHaveBeenCalled();
  });

  it('coupure passagère : créé au second essai, avec l’heure d’appel d’origine', async () => {
    jest.useFakeTimers();
    const { service, envois, envoi } = monter();
    envois.creer.mockRejectedValueOnce(new Error('coupure'));
    service.signaler(APPEL);
    await jest.advanceTimersByTimeAsync(999);
    expect(envois.creer).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(envois.creer.mock.calls).toEqual([[3, APPEL], [3, APPEL]]);
    expect(envoi.declencher).toHaveBeenCalledTimes(1);
    expect(erreurs).not.toHaveBeenCalled();
  });

  it.each(['etat', 'envois'] as const)('panne de %s : trois essais, une seule erreur, jamais levée', async (ou) => {
    const m = monter();
    const panne = new Error('base injoignable');
    if (ou === 'etat') m.etat.actif.mockRejectedValue(panne);
    else m.envois.creer.mockRejectedValue(panne);
    jest.useFakeTimers();
    expect(() => m.service.signaler(APPEL)).not.toThrow();
    await jest.advanceTimersByTimeAsync(5_999);
    expect(erreurs).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(m.etat.actif).toHaveBeenCalledTimes(3);
    expect(erreurs).toHaveBeenCalledTimes(1);
    expect(erreurs).toHaveBeenCalledWith('Appel non notifié (VESTIAIRE, activité 12) : base injoignable');
    expect(m.envoi.declencher).not.toHaveBeenCalled();
  });
});

describe('NettoyagePushService', () => {
  function monter(edition: ReturnType<typeof makeEdition> | null = makeEdition()) {
    const reader = makeReader(edition);
    const abonnements = { purger: jest.fn().mockResolvedValue(1) };
    const envois = {
      purger: jest.fn().mockResolvedValue(0),
      supprimerVestiaire: jest.fn().mockResolvedValue(undefined),
    };
    return { reader, abonnements, envois, service: new NettoyagePushService(reader as any, abonnements as any, envois as any) };
  }

  it.each([
    ['pendant le tournoi : seulement les autres éditions', PENDANT, 3],
    ['tournoi terminé : tout', FIN, null],
  ])('%s', async (_cas, quand, garder) => {
    const { service, abonnements, envois } = monter();
    await service.nettoyer(quand);
    expect(abonnements.purger).toHaveBeenCalledWith(garder);
    expect(envois.purger).toHaveBeenCalledWith(garder);
  });

  it('aucune édition active : ne supprime rien', async () => {
    const { service, abonnements } = monter(null);
    await service.nettoyer(PENDANT);
    expect(abonnements.purger).not.toHaveBeenCalled();
  });

  it('viderTout et oublierAppelsVestiaire', async () => {
    const { service, abonnements, envois } = monter();
    await service.viderTout();
    await service.oublierAppelsVestiaire(3);
    expect(abonnements.purger).toHaveBeenCalledWith(null);
    expect(envois.supprimerVestiaire).toHaveBeenCalledWith(3);
  });

  it('tables absentes ou lecture seule : rien', async () => {
    const { service, reader, envois } = monter();
    reader.tablesPresentes.mockResolvedValue(false);
    await service.viderTout();
    reader.tablesPresentes.mockResolvedValue(true);
    process.env.API_READ_ONLY = 'true';
    await service.viderTout();
    expect(envois.purger).not.toHaveBeenCalled();
  });

  it('une panne ne remonte jamais à la purge de saison ni à la confirmation', async () => {
    const { service, envois } = monter();
    envois.purger.mockRejectedValue(new Error('panne'));
    envois.supprimerVestiaire.mockRejectedValue(new Error('panne'));
    await expect(service.viderTout()).resolves.toBeUndefined();
    await expect(service.oublierAppelsVestiaire(3)).resolves.toBeUndefined();
    expect(erreurs).toHaveBeenCalledTimes(2);
  });

  it('au démarrage puis toutes les heures, jusqu’à l’arrêt', async () => {
    jest.useFakeTimers({ now: PENDANT });
    const { service, envois } = monter();
    service.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(3_600_000);
    expect(envois.purger).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(7_200_000);
    expect(envois.purger).toHaveBeenCalledTimes(2);
  });
});

it('decrireErreur : une ligne bornée, sans la requête de Prisma', () => {
  expect(decrireErreur('x')).toBe('erreur inconnue');
  expect(decrireErreur(Object.assign(new Error('SELECT …'), { code: 'P2021' }))).toBe('Error P2021');
  expect(decrireErreur(new Error('SELECT secret\n\nTable absente'))).toBe('Table absente');
  expect(decrireErreur(new Error('x'.repeat(500)))).toHaveLength(200);
});
