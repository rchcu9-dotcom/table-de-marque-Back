import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GenererGrilleCreneauxDto } from './generer-grille-creneaux.dto';

const proprietes = async (body: unknown) =>
  (await validate(plainToInstance(GenererGrilleCreneauxDto, body))).map((e) => e.property);

const BASE = { activiteId: 1, jourId: 2 };

describe('GenererGrilleCreneauxDto (G4)', () => {
  it('accepte une plage simple, des plages et tous les paramètres', async () => {
    expect(await proprietes({ ...BASE, heureDebut: '2027-05-14T09:20:00.000Z', nbCreneaux: 12 })).toEqual([]);
    expect(
      await proprietes({
        ...BASE,
        plages: [
          { debut: '2027-05-14T07:30:00.000Z', nbCreneaux: 2 },
          { debut: '2027-05-14T12:30:00.000Z', nbCreneaux: 10 },
        ],
        capacite: 1,
        decalageMin: 0,
        dureeMin: 40,
        remplacerLibres: true,
      }),
    ).toEqual([]);
    expect(await proprietes(BASE)).toEqual([]);
  });

  it.each([
    [{ activiteId: 'x', jourId: 2 }, 'activiteId'],
    [{ activiteId: 1 }, 'jourId'],
    [{ ...BASE, heureDebut: '11h20' }, 'heureDebut'],
    [{ ...BASE, nbCreneaux: 0 }, 'nbCreneaux'],
    [{ ...BASE, nbCreneaux: 201 }, 'nbCreneaux'],
    [{ ...BASE, plages: [] }, 'plages'],
    [{ ...BASE, plages: Array.from({ length: 11 }, () => ({ debut: '2027-05-14T07:30:00.000Z', nbCreneaux: 1 })) }, 'plages'],
    [{ ...BASE, plages: [{ debut: 'demain', nbCreneaux: 1 }] }, 'plages'],
    [{ ...BASE, plages: [{ debut: '2027-05-14T07:30:00.000Z', nbCreneaux: 0 }] }, 'plages'],
    [{ ...BASE, capacite: 0 }, 'capacite'],
    [{ ...BASE, capacite: 21 }, 'capacite'],
    [{ ...BASE, decalageMin: -5 }, 'decalageMin'],
    [{ ...BASE, decalageMin: 121 }, 'decalageMin'],
    [{ ...BASE, dureeMin: 0 }, 'dureeMin'],
    [{ ...BASE, dureeMin: 601 }, 'dureeMin'],
    [{ ...BASE, remplacerLibres: 'oui' }, 'remplacerLibres'],
  ])('refuse %j (%s)', async (body, propriete) => {
    expect(await proprietes(body)).toContain(propriete);
  });
});
