import 'reflect-metadata';
import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { TableDeMarquePreparationController } from './table-de-marque-preparation.controller';
import { MettreAJourPreparationDto } from '../../application/dto/mettre-a-jour-preparation.dto';

const VIEW = {
  numMatch: 29,
  equipe1: { connue: true, appeleeAt: null },
  equipe2: { connue: true, appeleeAt: null },
  feuillesVerifiees: false,
  arbitresPresents: false,
  complete: false,
  updatedAt: null,
};

function makeController() {
  const getPreparation = { execute: jest.fn().mockResolvedValue(VIEW) };
  const mettreAJour = { execute: jest.fn().mockResolvedValue(VIEW) };
  const controller = new TableDeMarquePreparationController(
    getPreparation as any,
    mettreAJour as any,
  );
  return { controller, getPreparation, mettreAJour };
}

const user = { id: 7, role: 'TABLE_DE_MARQUE' } as any;

describe('TableDeMarquePreparationController', () => {
  const ancienReadOnly = process.env.API_READ_ONLY;
  afterEach(() => {
    if (ancienReadOnly === undefined) delete process.env.API_READ_ONLY;
    else process.env.API_READ_ONLY = ancienReadOnly;
  });

  it('GET délègue au use case de lecture', async () => {
    const { controller, getPreparation } = makeController();

    await expect(controller.preparation(29)).resolves.toBe(VIEW);
    expect(getPreparation.execute).toHaveBeenCalledWith(29);
  });

  it("PATCH transmet le DTO et l'id de l'utilisateur connecté (updatedBy)", async () => {
    const { controller, mettreAJour } = makeController();
    const dto = { equipe1Appelee: true };

    await expect(controller.majPreparation(29, dto, user)).resolves.toBe(VIEW);
    expect(mettreAJour.execute).toHaveBeenCalledWith(29, dto, 7);
  });

  it('PATCH sans utilisateur résolu : updatedBy null', async () => {
    const { controller, mettreAJour } = makeController();

    await controller.majPreparation(29, { feuillesVerifiees: true }, undefined as any);

    expect(mettreAJour.execute).toHaveBeenCalledWith(29, { feuillesVerifiees: true }, null);
  });

  it('PATCH refusé quand l’API est en lecture seule', async () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, mettreAJour } = makeController();

    await expect(
      controller.majPreparation(29, { feuillesVerifiees: true }, user),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(mettreAJour.execute).not.toHaveBeenCalled();
  });

  it.each(['preparation', 'majPreparation'] as const)(
    '%s est réservée aux rôles TABLE_DE_MARQUE et ORGANISATEUR',
    (handler) => {
      const roles = Reflect.getMetadata(
        ROLES_KEY,
        TableDeMarquePreparationController.prototype[handler],
      );
      expect(roles).toEqual(['TABLE_DE_MARQUE', 'ORGANISATEUR']);
    },
  );
});

describe('MettreAJourPreparationDto (ValidationPipe)', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const valider = (body: unknown) =>
    pipe.transform(body, { type: 'body', metatype: MettreAJourPreparationDto });

  it('accepte des booléens', async () => {
    await expect(
      valider({ equipe1Appelee: true, feuillesVerifiees: false }),
    ).resolves.toMatchObject({ equipe1Appelee: true, feuillesVerifiees: false });
  });

  it('accepte un corps sans champ (le use case renvoie 400)', async () => {
    await expect(valider({})).resolves.toBeInstanceOf(MettreAJourPreparationDto);
  });

  it.each([
    { equipe1Appelee: 'oui' },
    { equipe2Appelee: 1 },
    { feuillesVerifiees: 'true' },
  ])('refuse une valeur non booléenne : %p', async (body) => {
    await expect(valider(body)).rejects.toThrow();
  });

  it('laisse passer null (@IsOptional) : le use case le traite comme absent', async () => {
    await expect(valider({ equipe1Appelee: null })).resolves.toMatchObject({
      equipe1Appelee: null,
    });
  });
});
