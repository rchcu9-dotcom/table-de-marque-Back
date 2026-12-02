import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateParametresSportifsDto } from './update-parametres-sportifs.dto';

const proprietes = async (body: unknown) =>
  (await validate(plainToInstance(UpdateParametresSportifsDto, body))).map((e) => e.property);

describe('UpdateParametresSportifsDto — ordonnancement sur la patinoire (O13)', () => {
  it('accepte les valeurs 2027, les bornes et null', async () => {
    expect(await proprietes({ surfacageTousLesNMatchs: 4, surfacageAvantFinale: true, delaiClotureClassementMin: 43 })).toEqual([]);
    expect(await proprietes({ surfacageTousLesNMatchs: 1, delaiClotureClassementMin: 0 })).toEqual([]);
    expect(await proprietes({ surfacageTousLesNMatchs: 20, delaiClotureClassementMin: 240 })).toEqual([]);
    expect(await proprietes({ surfacageTousLesNMatchs: null, delaiClotureClassementMin: null })).toEqual([]);
    expect(await proprietes({})).toEqual([]);
  });

  it.each([
    [{ surfacageTousLesNMatchs: 0 }, 'surfacageTousLesNMatchs'],
    [{ surfacageTousLesNMatchs: 21 }, 'surfacageTousLesNMatchs'],
    [{ surfacageTousLesNMatchs: 2.5 }, 'surfacageTousLesNMatchs'],
    [{ surfacageAvantFinale: 'oui' }, 'surfacageAvantFinale'],
    [{ delaiClotureClassementMin: -1 }, 'delaiClotureClassementMin'],
    [{ delaiClotureClassementMin: 241 }, 'delaiClotureClassementMin'],
  ])('refuse %j', async (body, propriete) => {
    expect(await proprietes(body)).toContain(propriete);
  });
});
