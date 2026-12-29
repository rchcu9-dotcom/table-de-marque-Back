import { Logger } from '@nestjs/common';
import {
  ENV_ACTIF,
  PENDANT,
  poserEnv,
  VAPID,
} from '../../__fixtures__/notifications.fixtures';
import { NotifierButService } from './notifier-but.service';
import { SurveillanceRepasService } from './surveillance-repas.service';

// Repas et buts : création des envois. L'envoi lui-même est dans envoi-push.service.spec.ts.

let erreurs: jest.SpyInstance;
beforeEach(() => {
  poserEnv(ENV_ACTIF);
  jest.useFakeTimers({ now: PENDANT });
  erreurs = jest.spyOn(Logger.prototype, 'error').mockImplementation();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  poserEnv();
});
const avancer = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

function commun() {
  return {
    etat: { actif: jest.fn().mockResolvedValue({ editionId: 3, vapid: VAPID }) },
    envois: { annoncer: jest.fn().mockResolvedValue(undefined) },
    envoi: { declencher: jest.fn() },
  };
}

describe('NotifierButService', () => {
  const BUT = { butId: 87, numMatch: 12, ajouteAt: PENDANT };
  function monter() {
    const c = commun();
    const buts = { equipesAPrevenir: jest.fn().mockResolvedValue([11, 10]) };
    const service = new NotifierButService(c.etat as any, buts as any, c.envois as any, c.envoi as any);
    return { ...c, buts, service };
  }

  it('prévient les deux équipes, puis réveille la voie des annonces, sans faire attendre', async () => {
    const m = monter();
    expect(m.service.signaler(BUT)).toBeUndefined();
    expect(m.envois.annoncer).not.toHaveBeenCalled();
    await avancer();
    expect(m.buts.equipesAPrevenir).toHaveBeenCalledWith(12, PENDANT);
    expect(m.envois.annoncer.mock.calls).toEqual([
      [3, { type: 'BUT', activite: 87, taEquipeIds: [11, 10], appelAt: PENDANT }],
    ]);
    expect(m.envoi.declencher.mock.calls).toEqual([['ANNONCES']]);
  });

  it.each([
    ['personne à prévenir', (m: ReturnType<typeof monter>) => m.buts.equipesAPrevenir.mockResolvedValue([])],
    ['fonction inactive', (m: ReturnType<typeof monter>) => m.etat.actif.mockResolvedValue(null)],
    ['API en lecture seule', () => poserEnv({ ...ENV_ACTIF, API_READ_ONLY: 'true' })],
  ])('%s : rien', async (_cas, regler) => {
    const m = monter();
    regler(m);
    m.service.signaler(BUT);
    await avancer();
    expect(m.envois.annoncer).not.toHaveBeenCalled();
    expect(m.envoi.declencher).not.toHaveBeenCalled();
  });

  it('coupure passagère : même heure au second essai', async () => {
    const m = monter();
    m.envois.annoncer.mockRejectedValueOnce(new Error('coupure'));
    m.service.signaler(BUT);
    await avancer(1_000);
    const heures = m.envois.annoncer.mock.calls.map(([, a]) => a.appelAt);
    expect(heures).toEqual([PENDANT, PENDANT]);
    expect(erreurs).not.toHaveBeenCalled();
  });

  it('panne longue : trois essais, une erreur au journal, jamais levée', async () => {
    const m = monter();
    m.buts.equipesAPrevenir.mockRejectedValue(new Error('base injoignable'));
    expect(() => m.service.signaler(BUT)).not.toThrow();
    await avancer(60_000);
    expect(m.buts.equipesAPrevenir).toHaveBeenCalledTimes(3);
    expect(erreurs.mock.calls).toEqual([['But non notifié (match 12, but 87) : base injoignable']]);
  });
});

describe('SurveillanceRepasService', () => {
  const MIDI = new Date('2027-05-22T12:00:00+02:00');
  const repas = (creneauId: number, taEquipeId: number) => ({ creneauId, taEquipeId, equipeNom: 'x', debut: MIDI });
  let service: SurveillanceRepasService;
  function monter(dus: object[] = [repas(1, 11), repas(2, 10)]) {
    const c = commun();
    const lecteur = { repasDus: jest.fn().mockResolvedValue(dus) };
    service = new SurveillanceRepasService(c.etat as any, lecteur as any, c.envois as any, c.envoi as any);
    return { ...c, lecteur };
  }
  afterEach(() => service.onModuleDestroy());

  it('une annonce par repas, datée de l’heure prévue et non du passage', async () => {
    const m = monter();
    await service.passer();
    expect(m.lecteur.repasDus).toHaveBeenCalledWith(3, PENDANT);
    const appelAt = new Date('2027-05-22T11:45:00+02:00');
    expect(m.envois.annoncer.mock.calls).toEqual([
      [3, { type: 'REPAS', activite: 1, taEquipeIds: [11], appelAt }],
      [3, { type: 'REPAS', activite: 2, taEquipeIds: [10], appelAt }],
    ]);
    expect(m.envoi.declencher.mock.calls).toEqual([['ANNONCES']]);
  });

  it('au démarrage puis toutes les 30 s (critère 1 : une minute au plus), jusqu’à l’arrêt', async () => {
    const m = monter([]);
    service.onApplicationBootstrap();
    await avancer();
    expect(m.lecteur.repasDus).toHaveBeenCalledTimes(1);
    await avancer(60_000);
    expect(m.lecteur.repasDus).toHaveBeenCalledTimes(3);
    service.onModuleDestroy();
    await avancer(120_000);
    expect(m.lecteur.repasDus).toHaveBeenCalledTimes(3);
    expect(m.envoi.declencher).not.toHaveBeenCalled();
  });

  it('un passage lent n’est pas doublé', async () => {
    const m = monter();
    let finir!: (r: object[]) => void;
    m.lecteur.repasDus.mockReturnValueOnce(new Promise((r) => (finir = r)));
    service.onApplicationBootstrap();
    await avancer(60_000);
    expect(m.lecteur.repasDus).toHaveBeenCalledTimes(1);
    finir([]);
    await avancer(30_000);
    expect(m.lecteur.repasDus).toHaveBeenCalledTimes(2);
  });

  it('panne : au journal, puis reprise au passage suivant', async () => {
    const m = monter();
    m.lecteur.repasDus.mockRejectedValueOnce(new Error('panne'));
    await expect(service.passer()).resolves.toBeUndefined();
    expect(erreurs).toHaveBeenCalledWith('Annonce des repas interrompue : panne');
    await service.passer();
    expect(m.envois.annoncer).toHaveBeenCalledTimes(2);
  });

  it('fonction inactive ou lecture seule : le planning n’est pas lu (critère 14)', async () => {
    const m = monter();
    m.etat.actif.mockResolvedValueOnce(null);
    await service.passer();
    poserEnv({ ...ENV_ACTIF, API_READ_ONLY: 'true' });
    await service.passer();
    expect(m.lecteur.repasDus).not.toHaveBeenCalled();
  });
});
