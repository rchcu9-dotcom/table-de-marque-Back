import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import {
  EnregistrerMitrailletteDto,
  PresenceMitrailletteDto,
} from '../../application/dto/mitraillette.dto';
import { ChallengeSaisieController } from './challenge-saisie.controller';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — routes privées (Arch A3).
const user = {
  id: 5,
  providerUid: 'g',
  email: 'x',
  displayName: null,
  pseudo: null,
  role: 'TABLE_DE_MARQUE' as const,
};
const uc = () => ({ execute: jest.fn().mockResolvedValue({ ok: true }) });
const discipline = 'vitesse_gardiens';

function controleur() {
  const [lire, valider, rouvrir, mitraillette, enregistrer, presence] =
    Array.from({ length: 6 }, uc);
  const Ctor = ChallengeSaisieController as unknown as new (
    ...args: unknown[]
  ) => ChallengeSaisieController;
  const c = new Ctor(
    ...Array.from({ length: 13 }, uc),
    lire,
    valider,
    rouvrir,
    mitraillette,
    enregistrer,
    presence,
  );
  return { c, lire, valider, rouvrir, mitraillette, enregistrer, presence };
}

describe('ChallengeSaisieController : gardiens du J2', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it.each([
    ['finalesVitesseGardiens', 'finales/vitesse-gardiens'],
    ['validerCourseGardiens', 'finales/vitesse-gardiens/courses/:tour/:numero'],
    [
      'rouvrirCourseGardiens',
      'finales/vitesse-gardiens/courses/:tour/:numero/rouvrir',
    ],
    ['mitraillette', 'mitraillette'],
    ['resultatMitraillette', 'mitraillette/gardiens/:taJoueurId/resultat'],
    [
      'presenceGardienMitraillette',
      'mitraillette/gardiens/:taJoueurId/presence',
    ],
  ] as const)(
    '%s : privée, opérateurs seulement, sur %s',
    (methode, chemin) => {
      const handler = ChallengeSaisieController.prototype[methode];
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        'TABLE_DE_MARQUE',
        'ORGANISATEUR',
      ]);
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(chemin);
    },
  );

  it('finales : la discipline gardiens est transmise à chaque use case', async () => {
    const { c, lire, valider, rouvrir } = controleur();
    await c.finalesVitesseGardiens();
    await c.validerCourseGardiens('DF', 3, { arrivees: [] }, user);
    await c.rouvrirCourseGardiens('DF', 3, user);
    expect(lire.execute).toHaveBeenCalledWith(discipline);
    expect(valider.execute).toHaveBeenCalledWith({
      discipline,
      tour: 'DF',
      numero: 3,
      arrivees: [],
      saisiPar: 5,
    });
    expect(rouvrir.execute).toHaveBeenCalledWith({
      discipline,
      tour: 'DF',
      numero: 3,
      saisiPar: 5,
    });
  });

  it('mitraillette : gardien, buts ou présence, et auteur', async () => {
    const { c, enregistrer, presence } = controleur();
    await expect(c.mitraillette()).resolves.toEqual({ ok: true });
    await c.resultatMitraillette(7, { buts: 3 }, user);
    await c.presenceGardienMitraillette(7, { absent: true }, user);
    expect(enregistrer.execute).toHaveBeenCalledWith({
      taJoueurId: 7,
      buts: 3,
      saisiPar: 5,
    });
    expect(presence.execute).toHaveBeenCalledWith({
      taJoueurId: 7,
      absent: true,
      saisiPar: 5,
    });
  });

  it('API en lecture seule : les 4 écritures refusées (403), lectures permises', async () => {
    process.env.API_READ_ONLY = 'true';
    const { c, valider, rouvrir, enregistrer, presence } = controleur();
    for (const appel of [
      c.validerCourseGardiens('DF', 1, { arrivees: [] }, user),
      c.rouvrirCourseGardiens('DF', 1, user),
      c.resultatMitraillette(7, { buts: 3 }, user),
      c.presenceGardienMitraillette(7, { absent: true }, user),
    ]) {
      await expect(appel).rejects.toMatchObject({ status: 403 });
    }
    for (const u of [valider, rouvrir, enregistrer, presence]) {
      expect(u.execute).not.toHaveBeenCalled();
    }
    await expect(c.mitraillette()).resolves.toEqual({ ok: true });
    await expect(c.finalesVitesseGardiens()).resolves.toEqual({ ok: true });
  });

  it('corps : buts numériques et absent booléen obligatoires', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const valide = (
      metatype:
        | typeof EnregistrerMitrailletteDto
        | typeof PresenceMitrailletteDto,
      corps: object,
    ) => pipe.transform(corps, { type: 'body', metatype });
    await expect(
      valide(EnregistrerMitrailletteDto, { buts: 0 }),
    ).resolves.toEqual({ buts: 0 });
    await expect(
      valide(PresenceMitrailletteDto, { absent: false }),
    ).resolves.toEqual({ absent: false });
    for (const appel of [
      valide(EnregistrerMitrailletteDto, {}),
      valide(EnregistrerMitrailletteDto, { buts: '3' }),
      valide(PresenceMitrailletteDto, {}),
      valide(PresenceMitrailletteDto, { absent: 'oui' }),
    ]) {
      await expect(appel).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
