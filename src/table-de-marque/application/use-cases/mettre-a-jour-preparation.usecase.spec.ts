import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MettreAJourPreparationUseCase } from './mettre-a-jour-preparation.usecase';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import {
  makeMatchLive,
  makeMatchLiveRepo,
  makeStreamService,
} from './__fixtures__/match-live.fixtures';
import {
  APPEL_AT,
  makeMatchPreparation,
  makeMatchPreparationRepo,
} from './__fixtures__/match-preparation.fixtures';

const NOW = new Date('2026-11-21T10:00:00.000Z');

function makeUseCase(
  opts: {
    prepRepo?: Parameters<typeof makeMatchPreparationRepo>[0];
    liveRepo?: Parameters<typeof makeMatchLiveRepo>[0];
  } = {},
) {
  const prepRepo = makeMatchPreparationRepo(opts.prepRepo);
  const liveRepo = makeMatchLiveRepo(opts.liveRepo);
  const streamService = makeStreamService();
  const notifier = { signaler: jest.fn() };
  const useCase = new MettreAJourPreparationUseCase(
    prepRepo as any,
    liveRepo as any,
    streamService as any,
    notifier,
  );
  const saved = (): MatchPreparation => prepRepo.upsert.mock.calls[0][0];
  return { useCase, prepRepo, liveRepo, streamService, notifier, saved };
}

const avecLigne = (prep: MatchPreparation) => ({
  findByNumMatch: jest.fn().mockResolvedValue(prep),
});

describe('MettreAJourPreparationUseCase', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  describe('appel des équipes', () => {
    it("appeler l'équipe 1 fixe l'heure d'appel côté serveur et crée la ligne", async () => {
      const { useCase, saved } = makeUseCase();

      const view = await useCase.execute(29, { equipe1Appelee: true }, 7);

      expect(saved()).toMatchObject({
        numMatch: 29,
        equipe1AppeleeAt: NOW,
        equipe2AppeleeAt: null,
        feuillesVerifiees: false,
        arbitresPresents: false,
        updatedBy: 7,
      });
      expect(view.equipe1.appeleeAt).toBe(NOW.toISOString());
      expect(view.equipe2.appeleeAt).toBeNull();
    });

    it("rappeler une équipe déjà appelée garde l'heure du premier appel (idempotent)", async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: avecLigne(makeMatchPreparation({ equipe2AppeleeAt: APPEL_AT })),
      });

      const view = await useCase.execute(29, { equipe2Appelee: true }, 8);

      expect(saved().equipe2AppeleeAt).toEqual(APPEL_AT);
      expect(view.equipe2.appeleeAt).toBe(APPEL_AT.toISOString());
    });

    it("annuler l'appel remet l'heure à null", async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: avecLigne(
          makeMatchPreparation({ equipe1AppeleeAt: APPEL_AT, equipe2AppeleeAt: APPEL_AT }),
        ),
      });

      await useCase.execute(29, { equipe1Appelee: false }, 7);

      expect(saved().equipe1AppeleeAt).toBeNull();
      expect(saved().equipe2AppeleeAt).toEqual(APPEL_AT);
    });

    it('annuler un appel reste possible pour une équipe non résolue', async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: {
          findEquipesDuMatch: jest
            .fn()
            .mockResolvedValue({ equipeId1: null, equipeId2: 20 }),
          findByNumMatch: jest
            .fn()
            .mockResolvedValue(makeMatchPreparation({ equipe1AppeleeAt: APPEL_AT })),
        },
      });

      await useCase.execute(29, { equipe1Appelee: false }, 7);

      expect(saved().equipe1AppeleeAt).toBeNull();
    });

    it.each([
      [1, { equipeId1: null, equipeId2: 20 }, { equipe1Appelee: true }],
      [2, { equipeId1: 10, equipeId2: null }, { equipe2Appelee: true }],
    ])(
      '422 : appeler l’équipe %s dont la place n’est pas résolue (critère 2)',
      async (_cote, equipes, dto) => {
        const { useCase, prepRepo, streamService } = makeUseCase({
          prepRepo: { findEquipesDuMatch: jest.fn().mockResolvedValue(equipes) },
        });

        await expect(useCase.execute(31, dto, 7)).rejects.toBeInstanceOf(
          UnprocessableEntityException,
        );
        expect(prepRepo.upsert).not.toHaveBeenCalled();
        expect(streamService.emit).not.toHaveBeenCalled();
      },
    );
  });

  describe('cases à cocher', () => {
    it('met à jour feuilles et arbitres sans toucher aux appels', async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: avecLigne(
          makeMatchPreparation({ equipe1AppeleeAt: APPEL_AT, arbitresPresents: true }),
        ),
      });

      const view = await useCase.execute(29, { feuillesVerifiees: true }, 7);

      expect(saved()).toMatchObject({
        equipe1AppeleeAt: APPEL_AT,
        equipe2AppeleeAt: null,
        feuillesVerifiees: true,
        arbitresPresents: true,
      });
      expect(view.complete).toBe(false);
    });

    it('décocher repasse à false', async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: avecLigne(makeMatchPreparation({ arbitresPresents: true })),
      });

      await useCase.execute(29, { arbitresPresents: false }, 7);

      expect(saved().arbitresPresents).toBe(false);
    });

    it('complete devient vrai quand le 4e élément est fait', async () => {
      const { useCase } = makeUseCase({
        prepRepo: avecLigne(
          makeMatchPreparation({
            equipe1AppeleeAt: APPEL_AT,
            equipe2AppeleeAt: APPEL_AT,
            feuillesVerifiees: true,
          }),
        ),
      });

      const view = await useCase.execute(29, { arbitresPresents: true }, 7);

      expect(view.complete).toBe(true);
    });

    it('applique plusieurs champs en une seule requête', async () => {
      const { useCase, saved, prepRepo } = makeUseCase();

      await useCase.execute(
        29,
        { equipe1Appelee: true, equipe2Appelee: true, feuillesVerifiees: true, arbitresPresents: true },
        null,
      );

      expect(prepRepo.upsert).toHaveBeenCalledTimes(1);
      expect(saved().complete).toBe(true);
      expect(saved().updatedBy).toBeNull();
    });
  });

  describe('contrôles', () => {
    it('400 si aucun champ n’est fourni', async () => {
      const { useCase, prepRepo } = makeUseCase();

      await expect(useCase.execute(29, {}, 7)).rejects.toBeInstanceOf(BadRequestException);
      expect(prepRepo.findEquipesDuMatch).not.toHaveBeenCalled();
      expect(prepRepo.upsert).not.toHaveBeenCalled();
    });

    it('400 si tous les champs fournis valent null (null = absent)', async () => {
      const { useCase, prepRepo } = makeUseCase();

      await expect(
        useCase.execute(29, { equipe1Appelee: null, feuillesVerifiees: null } as any, 7),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prepRepo.upsert).not.toHaveBeenCalled();
    });

    it("null sur un appel ne l'enregistre pas, même pour une équipe non résolue", async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: {
          findEquipesDuMatch: jest
            .fn()
            .mockResolvedValue({ equipeId1: null, equipeId2: 20 }),
        },
      });

      await useCase.execute(31, { equipe1Appelee: null, arbitresPresents: true } as any, 7);

      expect(saved().equipe1AppeleeAt).toBeNull();
      expect(saved().arbitresPresents).toBe(true);
    });

    it('null sur un appel existant le conserve', async () => {
      const { useCase, saved } = makeUseCase({
        prepRepo: avecLigne(makeMatchPreparation({ equipe2AppeleeAt: APPEL_AT })),
      });

      await useCase.execute(29, { equipe2Appelee: null, feuillesVerifiees: true } as any, 7);

      expect(saved().equipe2AppeleeAt).toEqual(APPEL_AT);
    });

    it('404 si le N° est absent de TA_MATCHS', async () => {
      const { useCase, prepRepo } = makeUseCase({
        prepRepo: { findEquipesDuMatch: jest.fn().mockResolvedValue(null) },
      });

      await expect(useCase.execute(999, { feuillesVerifiees: true }, 7)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prepRepo.upsert).not.toHaveBeenCalled();
    });

    it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE])(
      'autorisé quand le match est %s',
      async (etat) => {
        const { useCase, prepRepo } = makeUseCase({
          liveRepo: { findByNumMatch: jest.fn().mockResolvedValue(makeMatchLive({ etat })) },
        });

        await useCase.execute(29, { arbitresPresents: true }, 7);

        expect(prepRepo.upsert).toHaveBeenCalledTimes(1);
      },
    );

    it('autorisé sans ligne match_live (PLANIFIE implicite)', async () => {
      const { useCase, prepRepo } = makeUseCase();

      await useCase.execute(29, { arbitresPresents: true }, 7);

      expect(prepRepo.upsert).toHaveBeenCalledTimes(1);
    });

    it.each([MatchLiveEtat.EN_COURS, MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE])(
      '409 : préparation figée quand le match est %s',
      async (etat) => {
        const { useCase, prepRepo, streamService } = makeUseCase({
          liveRepo: { findByNumMatch: jest.fn().mockResolvedValue(makeMatchLive({ etat })) },
        });

        await expect(useCase.execute(29, { equipe1Appelee: true }, 7)).rejects.toBeInstanceOf(
          ConflictException,
        );
        expect(prepRepo.upsert).not.toHaveBeenCalled();
        expect(streamService.emit).not.toHaveBeenCalled();
      },
    );
  });

  describe('notification de l’appel (ADR-010)', () => {
    const appel = (taEquipeId: number) => ({
      type: 'VESTIAIRE',
      activite: 29,
      taEquipeId,
      appelAt: NOW,
    });
    const equipes = {
      findEquipesDuMatch: jest
        .fn()
        .mockResolvedValue({ equipeId1: 10, equipeId2: 20 }),
    };

    it('nouvel appel : signalé une fois, après l’enregistrement', async () => {
      const { useCase, notifier, prepRepo } = makeUseCase({ prepRepo: equipes });
      await useCase.execute(29, { equipe1Appelee: true }, 7);
      expect(notifier.signaler.mock.calls).toEqual([[appel(10)]]);
      expect(prepRepo.upsert.mock.invocationCallOrder[0]).toBeLessThan(
        notifier.signaler.mock.invocationCallOrder[0],
      );
    });

    it('les deux équipes en une requête : deux appels distincts', async () => {
      const { useCase, notifier } = makeUseCase({ prepRepo: equipes });
      await useCase.execute(29, { equipe1Appelee: true, equipe2Appelee: true }, 7);
      expect(notifier.signaler.mock.calls).toEqual([[appel(10)], [appel(20)]]);
    });

    it.each([
      ['second clic', { equipe1Appelee: true }],
      ['annulation', { equipe1Appelee: false }],
      ['autre case', { feuillesVerifiees: true }],
    ])('%s : rien n’est signalé', async (_cas, dto) => {
      const { useCase, notifier } = makeUseCase({
        prepRepo: avecLigne(makeMatchPreparation({ equipe1AppeleeAt: APPEL_AT })),
      });
      await useCase.execute(29, dto, 7);
      expect(notifier.signaler).not.toHaveBeenCalled();
    });

    it('diffusion SSE en échec après l’enregistrement : l’appel est quand même signalé (critère 12)', async () => {
      const { useCase, notifier, streamService } = makeUseCase({ prepRepo: equipes });
      streamService.emit.mockImplementation(() => {
        throw new Error('flux coupé');
      });
      await expect(
        useCase.execute(29, { equipe1Appelee: true }, 7),
      ).rejects.toThrow('flux coupé');
      expect(notifier.signaler.mock.calls).toEqual([[appel(10)]]);
    });

    it('enregistrement en échec : rien n’est signalé', async () => {
      const { useCase, notifier } = makeUseCase({
        prepRepo: { upsert: jest.fn().mockRejectedValue(new Error('panne')) },
      });
      await expect(
        useCase.execute(29, { equipe1Appelee: true }, 7),
      ).rejects.toThrow('panne');
      expect(notifier.signaler).not.toHaveBeenCalled();
    });
  });

  describe('diffusion SSE (critère 1)', () => {
    it('émet match-preparation avec l’état complet, sans être rejoué (retain:false)', async () => {
      const { useCase, streamService } = makeUseCase();

      const view = await useCase.execute(29, { equipe1Appelee: true }, 7);

      expect(streamService.emit).toHaveBeenCalledTimes(1);
      const [event, options] = streamService.emit.mock.calls[0];
      expect(event).toEqual({ type: 'match-preparation', ...view, timestamp: NOW.getTime() });
      expect(options).toEqual({ retain: false });
    });

    it("l'événement ne porte pas l'identité de l'opérateur", async () => {
      const { useCase, streamService } = makeUseCase();

      await useCase.execute(29, { equipe1Appelee: true }, 4242);

      const [event] = streamService.emit.mock.calls[0];
      expect(event).not.toHaveProperty('updatedBy');
      expect(JSON.stringify(event)).not.toContain('4242');
    });

    it("émet l'état renvoyé par le repository (source de vérité)", async () => {
      const persisted = makeMatchPreparation({
        equipe1AppeleeAt: APPEL_AT,
        feuillesVerifiees: true,
      });
      const { useCase, streamService } = makeUseCase({
        prepRepo: { upsert: jest.fn().mockResolvedValue(persisted) },
      });

      await useCase.execute(29, { equipe1Appelee: true }, 7);

      const [event] = streamService.emit.mock.calls[0];
      expect(event.equipe1.appeleeAt).toBe(APPEL_AT.toISOString());
      expect(event.feuillesVerifiees).toBe(true);
    });
  });
});
