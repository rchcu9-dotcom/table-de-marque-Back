import {
  ArgumentMetadata,
  BadRequestException,
  ParseEnumPipe,
  ValidationPipe,
} from '@nestjs/common';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ChallengeSaisieController } from './challenge-saisie.controller';
import { EnregistrerTempsDto } from '../../application/dto/enregistrer-temps.dto';
import { MarquerPresenceDto } from '../../application/dto/marquer-presence.dto';

const user = {
  id: 5,
  providerUid: 'g',
  email: 'x',
  displayName: null,
  pseudo: null,
  role: 'TABLE_DE_MARQUE' as const,
};

function controleur() {
  const getEquipes = { execute: jest.fn().mockResolvedValue([]) };
  const getPassage = { execute: jest.fn().mockResolvedValue({}) };
  const enregistrerTemps = { execute: jest.fn().mockResolvedValue({}) };
  const marquerPresence = { execute: jest.fn().mockResolvedValue({}) };
  const c = new ChallengeSaisieController(
    getEquipes as never,
    getPassage as never,
    enregistrerTemps as never,
    marquerPresence as never,
  );
  return { c, getEquipes, getPassage, enregistrerTemps, marquerPresence };
}

describe('ChallengeSaisieController', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it.each(['equipes', 'passage', 'temps', 'presence'] as const)(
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

  it('délègue les lectures', async () => {
    const { c, getEquipes, getPassage } = controleur();
    await c.equipes();
    await c.passage(10);
    expect(getEquipes.execute).toHaveBeenCalled();
    expect(getPassage.execute).toHaveBeenCalledWith(10);
  });

  it('temps : transmet l’atelier, le temps, la source et l’auteur', async () => {
    const { c, enregistrerTemps } = controleur();
    await c.temps(
      1,
      'gardien_gammes',
      { tempsMs: 21_340, source: 'CHRONO' },
      user,
    );
    expect(enregistrerTemps.execute).toHaveBeenCalledWith({
      taJoueurId: 1,
      atelier: 'gardien_gammes',
      tempsMs: 21_340,
      source: 'CHRONO',
      saisiPar: 5,
    });
  });

  it('presence : transmet absent, atelier et auteur', async () => {
    const { c, marquerPresence } = controleur();
    await c.presence(1, { absent: true }, user);
    expect(marquerPresence.execute).toHaveBeenCalledWith({
      taJoueurId: 1,
      absent: true,
      atelier: undefined,
      saisiPar: 5,
    });
  });

  it('API en lecture seule : écritures refusées (403)', async () => {
    process.env.API_READ_ONLY = 'true';
    const { c, enregistrerTemps } = controleur();
    await expect(
      c.temps(1, 'gardien_gammes', { tempsMs: 20_000, source: 'CHRONO' }, user),
    ).rejects.toMatchObject({ status: 403 });
    await expect(c.presence(1, { absent: true }, user)).rejects.toMatchObject({
      status: 403,
    });
    expect(enregistrerTemps.execute).not.toHaveBeenCalled();
  });

  it('atelier de la route : seuls gardien_gammes et gardien_vitesse passent le ParseEnumPipe', async () => {
    const pipe = new ParseEnumPipe({
      gardien_gammes: 'gardien_gammes',
      gardien_vitesse: 'gardien_vitesse',
    });
    const meta: ArgumentMetadata = { type: 'param', data: 'atelier' };
    await expect(pipe.transform('gardien_gammes', meta)).resolves.toBe(
      'gardien_gammes',
    );
    await expect(pipe.transform('gardien_arret', meta)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('validation des corps (ValidationPipe)', () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const valider = (metatype: new () => object, value: unknown) =>
      pipe.transform(value, { type: 'body', metatype });

    it('EnregistrerTempsDto : tempsMs entier et source CHRONO|MANUEL', async () => {
      await expect(
        valider(EnregistrerTempsDto, { tempsMs: 14_660, source: 'MANUEL' }),
      ).resolves.toBeDefined();
      await expect(
        valider(EnregistrerTempsDto, { tempsMs: 14.66, source: 'CHRONO' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerTempsDto, { tempsMs: '14660', source: 'CHRONO' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(EnregistrerTempsDto, { tempsMs: 14_660, source: 'AUTRE' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('MarquerPresenceDto : absent booléen, atelier gardien facultatif', async () => {
      await expect(
        valider(MarquerPresenceDto, { absent: true }),
      ).resolves.toBeDefined();
      await expect(
        valider(MarquerPresenceDto, {
          absent: false,
          atelier: 'gardien_vitesse',
        }),
      ).resolves.toBeDefined();
      await expect(
        valider(MarquerPresenceDto, { absent: 'oui' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        valider(MarquerPresenceDto, { absent: true, atelier: 'tir' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
