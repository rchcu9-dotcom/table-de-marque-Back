import { ResoudreSlotsEquipesService } from './resoudre-slots-equipes.service';

const slot = (over: Record<string, unknown>) => ({
  id: 1,
  editionId: 2,
  numMatch: 1,
  cote: 1,
  ref: 'ref:10',
  libellePlaceholder: 'Rouen',
  resolu: false,
  ...over,
});

describe('ResoudreSlotsEquipesService (B9)', () => {
  function make(slots: unknown[]) {
    const slotsRepo = {
      findAllByEdition: jest.fn().mockResolvedValue(slots),
      marquerResolu: jest.fn().mockResolvedValue(undefined),
    };
    const writer = { resoudreSlot: jest.fn().mockResolvedValue(undefined) };
    return {
      service: new ResoudreSlotsEquipesService(slotsRepo as any, writer as any),
      slotsRepo,
      writer,
    };
  }

  it('résout les slots ref:/libre: connus, sans résolution manuelle, avec le nom synchronisé', async () => {
    const { service, slotsRepo, writer } = make([
      slot({ id: 1, numMatch: 1, cote: 1, ref: 'ref:10' }),
      slot({
        id: 2,
        numMatch: 1,
        cote: 2,
        ref: 'libre:40',
        libellePlaceholder: 'Invités',
      }),
    ]);
    const nb = await service.resoudre(
      2,
      new Map([
        ['ref:10', 5],
        ['libre:40', 17],
      ]),
      new Map([[5, 'Rouen HC']]),
    );
    expect(nb).toBe(2);
    expect(writer.resoudreSlot).toHaveBeenCalledWith(1, 1, 5, 'Rouen HC');
    expect(writer.resoudreSlot).toHaveBeenCalledWith(1, 2, 17, 'Invités');
    expect(slotsRepo.marquerResolu).toHaveBeenCalledWith(
      1,
      5,
      'Rouen HC',
      false,
    );
    expect(slotsRepo.marquerResolu).toHaveBeenCalledWith(
      2,
      17,
      'Invités',
      false,
    );
  });

  it('ignore les slots déjà résolus, de poule / vainqueur, ou dont la clé n’a pas été synchronisée', async () => {
    const { service, writer } = make([
      slot({ id: 1, ref: 'ref:10', resolu: true }),
      slot({ id: 2, ref: 'POULE:A:1' }),
      slot({ id: 3, ref: 'ref:99' }),
    ]);
    expect(await service.resoudre(2, new Map([['ref:10', 5]]), new Map())).toBe(
      0,
    );
    expect(writer.resoudreSlot).not.toHaveBeenCalled();
  });
});
