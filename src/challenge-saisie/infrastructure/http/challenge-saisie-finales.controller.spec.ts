import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { ValiderCourseDto } from '../../application/dto/finales-vitesse.dto';
import { ChallengeSaisieController } from './challenge-saisie.controller';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — routes privées des finales (Arch A3).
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
  const [lire, valider, rouvrir] = [uc(), uc(), uc()];
  const autres = Array.from({ length: 13 }, uc);
  const Ctor = ChallengeSaisieController as unknown as new (
    ...args: unknown[]
  ) => ChallengeSaisieController;
  return {
    c: new Ctor(...autres, lire, valider, rouvrir),
    lire,
    valider,
    rouvrir,
  };
}

describe('ChallengeSaisieController : finales vitesse J2', () => {
  afterEach(() => {
    delete process.env.API_READ_ONLY;
  });

  it.each([
    'finalesVitesse',
    'validerCourseFinale',
    'rouvrirCourseFinale',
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

  it('transmet la course, les arrivées et l’auteur', async () => {
    const { c, lire, valider, rouvrir } = controleur();
    const arrivees = [{ taJoueurId: 1, place: 1, abandon: false }];
    await c.finalesVitesse();
    await c.validerCourseFinale('QF', 3, { arrivees }, user);
    await c.rouvrirCourseFinale('DF', 2, user);
    expect(lire.execute).toHaveBeenCalledWith();
    expect(valider.execute).toHaveBeenCalledWith({
      tour: 'QF',
      numero: 3,
      arrivees,
      saisiPar: 5,
    });
    expect(rouvrir.execute).toHaveBeenCalledWith({
      tour: 'DF',
      numero: 2,
      saisiPar: 5,
    });
  });

  it('API en lecture seule : écritures refusées (403), lecture permise', async () => {
    process.env.API_READ_ONLY = 'true';
    const { c, valider, rouvrir } = controleur();
    await expect(
      c.validerCourseFinale('QF', 1, { arrivees: [] }, user),
    ).rejects.toMatchObject({ status: 403 });
    await expect(c.rouvrirCourseFinale('QF', 1, user)).rejects.toMatchObject({
      status: 403,
    });
    expect(valider.execute).not.toHaveBeenCalled();
    expect(rouvrir.execute).not.toHaveBeenCalled();
    await expect(c.finalesVitesse()).resolves.toEqual({ ok: true });
  });

  describe('ValiderCourseDto', () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const valider = (arrivees: unknown) =>
      pipe.transform(
        { arrivees },
        { type: 'body', metatype: ValiderCourseDto },
      );
    const a = (p: object = {}) => ({
      taJoueurId: 1,
      place: 1,
      abandon: false,
      ...p,
    });

    it('accepte une place de 1 à 4 ou null', async () => {
      await expect(
        valider([a(), a({ place: 4 }), a({ place: null, abandon: true })]),
      ).resolves.toBeDefined();
    });

    it.each([
      ['pas un tableau', 'x'],
      ['5 coureurs', Array(5).fill(a())],
      ['place 0', [a({ place: 0 })]],
      ['place 5', [a({ place: 5 })]],
      ['place décimale', [a({ place: 1.5 })]],
      ['place absente', [{ taJoueurId: 1, abandon: false }]],
      ['abandon absent', [{ taJoueurId: 1, place: 1 }]],
      ['joueur non entier', [a({ taJoueurId: 'x' })]],
    ])('refuse : %s', async (_nom, arrivees) => {
      await expect(valider(arrivees)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });
});
