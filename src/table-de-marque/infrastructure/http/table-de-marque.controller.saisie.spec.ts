import 'reflect-metadata';
import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { TableDeMarqueController } from './table-de-marque.controller';

// docs/specs/tdm-saisie-ergonomique-et-controles.md §2.4 et §2.5 — 3 nouvelles routes.

function makeController() {
  const uc = () => ({ execute: jest.fn().mockResolvedValue('ok') });
  const deps = Array.from({ length: 14 }, uc);
  const controller = new (TableDeMarqueController as any)(...deps) as TableDeMarqueController;
  // Ordre du constructeur : …, getMatchLive (10), modifierBut (11), modifierPenalite (12), getReglesMatch (13).
  return { controller, modifierBut: deps[11], modifierPenalite: deps[12], getRegles: deps[13] };
}

const proto = TableDeMarqueController.prototype;

describe('TableDeMarqueController — saisie (feature 3)', () => {
  const ancien = process.env.API_READ_ONLY;
  afterEach(() => {
    process.env.API_READ_ONLY = ancien;
  });

  it.each([
    ['modifierButHandler', RequestMethod.PUT, ':numMatch/buts/:id'],
    ['modifierPenaliteHandler', RequestMethod.PUT, ':numMatch/penalites/:id'],
    ['regles', RequestMethod.GET, ':numMatch/regles'],
  ] as const)('%s : %s %s, réservée à TABLE_DE_MARQUE et ORGANISATEUR, jamais publique', (nom, methode, chemin) => {
    const handler = proto[nom];
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(methode);
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(chemin);
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['TABLE_DE_MARQUE', 'ORGANISATEUR']);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
  });

  it('PUT buts/:id délègue (numMatch, id, dto)', async () => {
    const { controller, modifierBut } = makeController();
    const dto = { equipeId: 1, buteurId: 2, tempsJeuSecondes: 3 };
    await expect(controller.modifierButHandler(29, 42, dto)).resolves.toBe('ok');
    expect(modifierBut.execute).toHaveBeenCalledWith(29, 42, dto);
  });

  it('PUT penalites/:id délègue (numMatch, id, dto)', async () => {
    const { controller, modifierPenalite } = makeController();
    const dto = { equipeId: 1, joueurId: 2, typePenaliteCode: 'mineure', tempsJeuDebut: 3 };
    await controller.modifierPenaliteHandler(29, 8, dto);
    expect(modifierPenalite.execute).toHaveBeenCalledWith(29, 8, dto);
  });

  it('GET regles délègue (numMatch)', async () => {
    const { controller, getRegles } = makeController();
    await controller.regles(29);
    expect(getRegles.execute).toHaveBeenCalledWith(29);
  });

  it('API en lecture seule : les corrections sont refusées (403), la lecture des règles reste possible', async () => {
    process.env.API_READ_ONLY = 'true';
    const { controller, modifierBut, getRegles } = makeController();
    await expect(controller.modifierButHandler(29, 42, {} as any)).rejects.toThrow(ForbiddenException);
    await expect(controller.modifierPenaliteHandler(29, 8, {} as any)).rejects.toThrow(ForbiddenException);
    expect(modifierBut.execute).not.toHaveBeenCalled();
    await controller.regles(29);
    expect(getRegles.execute).toHaveBeenCalled();
  });
});
