import 'reflect-metadata';
import { ROLES_KEY } from '@/auth/decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '@/auth/decorators/public.decorator';
import { TableDeMarqueAgendaController } from './table-de-marque-agenda.controller';

describe('TableDeMarqueAgendaController', () => {
  it("délègue au use case et renvoie l'agenda", async () => {
    const agenda = [{ type: 'surfacage', numLigne: 5 }];
    const useCase = { execute: jest.fn().mockResolvedValue(agenda) };
    const controller = new TableDeMarqueAgendaController(useCase as any);

    await expect(controller.agenda()).resolves.toBe(agenda);
    expect(useCase.execute).toHaveBeenCalledTimes(1);
  });

  it('route privée, réservée à TABLE_DE_MARQUE et ORGANISATEUR', () => {
    const handler = TableDeMarqueAgendaController.prototype.agenda;
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['TABLE_DE_MARQUE', 'ORGANISATEUR']);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBeUndefined();
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, TableDeMarqueAgendaController)).toBeUndefined();
  });

  it('est monté sur /table-de-marque/agenda', () => {
    expect(Reflect.getMetadata('path', TableDeMarqueAgendaController)).toBe('table-de-marque/agenda');
  });
});
