import {
  ArgumentMetadata,
  BadRequestException,
  ParseEnumPipe,
  ValidationPipe,
} from '@nestjs/common';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ChallengeSaisieController } from './challenge-saisie.controller';
import { EnregistrerResultatChampDto } from '../../application/dto/enregistrer-resultat-champ.dto';
import { MarquerPresenceChampDto } from '../../application/dto/marquer-presence-champ.dto';
import { ParametresChallengeDto } from '../../application/dto/parametres-challenge.dto';

const user = {
  id: 5,
  providerUid: 'g',
  email: 'x',
  displayName: null,
  pseudo: null,
  role: 'TABLE_DE_MARQUE' as const,
};
const uc = () => ({ execute: jest.fn().mockResolvedValue({ ok: true }) });

function controleur() {
  const m = {
    enregistrerChamp: uc(),
    presenceChamp: uc(),
    annuler: uc(),
    getFil: uc(),
    appeler: uc(),
    terminer: uc(),
    getClassement: uc(),
    getParametres: uc(),
    updateParametres: uc(),
  };
  const c = new ChallengeSaisieController(
    uc() as never,
    uc() as never,
    uc() as never,
    uc() as never,
    m.enregistrerChamp as never,
    m.presenceChamp as never,
    m.annuler as never,
    m.getFil as never,
    m.appeler as never,
    m.terminer as never,
    m.getClassement as never,
    m.getParametres as never,
    m.updateParametres as never,
  );
  return { c, ...m };
}

describe('ChallengeSaisieController : routes de la feature 1 (joueurs J1)', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it.each([
    'fil',
    'appelerEquipe',
    'terminerPassage',
    'resultatChamp',
    'presenceChampJoueur',
    'annulerSaisie',
    'classementProvisoire',
    'parametres',
    'modifierParametres',
  ] as const)(
    '%s : privée, réservée à TABLE_DE_MARQUE et ORGANISATEUR',
    (methode) => {
      const handler = ChallengeSaisieController.prototype[methode];
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        'TABLE_DE_MARQUE',
        'ORGANISATEUR',
      ]);
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
    },
  );

  it('délègue les lectures (fil, classement avec limite, paramètres)', async () => {
    const { c, getFil, getClassement, getParametres } = controleur();
    await c.fil();
    await c.classementProvisoire('tir');
    await c.classementProvisoire('glisse', '10');
    await c.parametres(3);
    expect(getFil.execute).toHaveBeenCalled();
    expect(getClassement.execute).toHaveBeenNthCalledWith(1, 'tir', 5);
    expect(getClassement.execute).toHaveBeenNthCalledWith(2, 'glisse', 10);
    expect(getParametres.execute).toHaveBeenCalledWith(3);
  });

  it('écritures : transmettent les paramètres et l’auteur', async () => {
    const {
      c,
      enregistrerChamp,
      presenceChamp,
      annuler,
      appeler,
      terminer,
      updateParametres,
    } = controleur();
    await c.resultatChamp(
      2,
      'glisse',
      { tempsMs: 18_200, portes: 2, source: 'CHRONO' },
      user,
    );
    expect(enregistrerChamp.execute).toHaveBeenCalledWith({
      taJoueurId: 2,
      atelier: 'glisse',
      tempsMs: 18_200,
      source: 'CHRONO',
      tirs: undefined,
      portes: 2,
      saisiPar: 5,
    });
    await c.resultatChamp(2, 'tir', { tirs: [1, 2, 3] }, user);
    expect(enregistrerChamp.execute).toHaveBeenLastCalledWith(
      expect.objectContaining({ atelier: 'tir', tirs: [1, 2, 3] }),
    );
    await c.presenceChampJoueur(2, 'vitesse', { absent: true }, user);
    expect(presenceChamp.execute).toHaveBeenCalledWith({
      taJoueurId: 2,
      atelier: 'vitesse',
      absent: true,
      saisiPar: 5,
    });
    await c.annulerSaisie(41, user);
    expect(annuler.execute).toHaveBeenCalledWith({ saisieId: 41, saisiPar: 5 });
    await c.appelerEquipe(10, user);
    expect(appeler.execute).toHaveBeenCalledWith({ taEquipeId: 10, par: 5 });
    await c.terminerPassage(10, user);
    expect(terminer.execute).toHaveBeenCalledWith({ taEquipeId: 10, par: 5 });
    await c.modifierParametres(3, { penalitePorteS: 3 });
    expect(updateParametres.execute).toHaveBeenCalledWith(3, {
      penalitePorteS: 3,
    });
  });

  it('API en lecture seule : toutes les écritures refusées (403), lectures permises', async () => {
    process.env.API_READ_ONLY = 'true';
    const m = controleur();
    await expect(
      m.c.resultatChamp(2, 'vitesse', { tempsMs: 14_000 }, user),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      m.c.presenceChampJoueur(2, 'vitesse', { absent: true }, user),
    ).rejects.toMatchObject({ status: 403 });
    await expect(m.c.annulerSaisie(1, user)).rejects.toMatchObject({
      status: 403,
    });
    await expect(m.c.appelerEquipe(10, user)).rejects.toMatchObject({
      status: 403,
    });
    await expect(m.c.terminerPassage(10, user)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      m.c.modifierParametres(3, { penalitePorteS: 3 }),
    ).rejects.toMatchObject({ status: 403 });
    for (const k of [
      'enregistrerChamp',
      'presenceChamp',
      'annuler',
      'appeler',
      'terminer',
      'updateParametres',
    ] as const) {
      expect(m[k].execute).not.toHaveBeenCalled();
    }
    await expect(m.c.fil()).resolves.toEqual({ ok: true });
  });

  it('atelier de la route : vitesse, tir, glisse seulement', async () => {
    const pipe = new ParseEnumPipe({
      vitesse: 'vitesse',
      tir: 'tir',
      glisse: 'glisse',
    });
    const meta: ArgumentMetadata = { type: 'param', data: 'atelier' };
    await expect(pipe.transform('glisse', meta)).resolves.toBe('glisse');
    await expect(pipe.transform('gardien_gammes', meta)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('validation des corps (ValidationPipe)', () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const valider = (metatype: new () => object, value: unknown) =>
      pipe.transform(value, { type: 'body', metatype });

    it('EnregistrerResultatChampDto', async () => {
      await expect(
        valider(EnregistrerResultatChampDto, {
          tempsMs: 14_660,
          source: 'MANUEL',
        }),
      ).resolves.toBeDefined();
      await expect(
        valider(EnregistrerResultatChampDto, { tirs: [0, 3, 2] }),
      ).resolves.toBeDefined();
      await expect(
        valider(EnregistrerResultatChampDto, { tempsMs: 18_200, portes: 2 }),
      ).resolves.toBeDefined();
      await expect(
        valider(EnregistrerResultatChampDto, { tempsMs: 14.6 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerResultatChampDto, { tirs: [1, 4, 0] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerResultatChampDto, { tirs: [1, 2] }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerResultatChampDto, { portes: 1.5 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerResultatChampDto, { source: 'AUTRE' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('MarquerPresenceChampDto : absent booléen', async () => {
      await expect(
        valider(MarquerPresenceChampDto, { absent: false }),
      ).resolves.toBeDefined();
      await expect(valider(MarquerPresenceChampDto, {})).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('ParametresChallengeDto : entiers de 0 à 30, facultatifs', async () => {
      await expect(valider(ParametresChallengeDto, {})).resolves.toBeDefined();
      await expect(
        valider(ParametresChallengeDto, {
          penalitePorteS: 0,
          penaliteButS: 30,
        }),
      ).resolves.toBeDefined();
      await expect(
        valider(ParametresChallengeDto, { penalitePorteS: 31 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(ParametresChallengeDto, { penaliteButS: -1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(ParametresChallengeDto, { penalitePorteS: 2.5 }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
