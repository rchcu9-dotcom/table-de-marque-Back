import {
  makeLigne,
  makePrismaMemoire,
} from '../__fixtures__/evenements.memoire';
import { PrismaEvenementsRepository } from '../infrastructure/prisma-evenements.repository';
import { LireEvenementsUseCase } from './lire-evenements.usecase';

const ilYA = (ms: number) => new Date(Date.now() - ms);

function make(agesMs: number[], numMatchs: number[] = []) {
  const { prisma } = makePrismaMemoire(
    agesMs.map((age, i) =>
      makeLigne({
        id: 10 + i,
        enregistreAt: ilYA(age),
        numMatch: numMatchs[i] ?? 12,
      }),
    ),
  );
  return new LireEvenementsUseCase(
    new PrismaEvenementsRepository(prisma as any),
  );
}
const ids = (r: { evenements: { id: number }[] }) =>
  r.evenements.map((e) => e.id);

describe('LireEvenementsUseCase', () => {
  it('critère 8 : page par page, chaque événement une fois et dans l’ordre', async () => {
    const useCase = make(Array(7).fill(60_000));
    const vus: number[] = [];
    let apres = 0;
    let tours = 0;
    for (let suite = true; suite; tours++) {
      const page = await useCase.execute({ apres, limite: 3 });
      vus.push(...ids(page));
      apres = page.curseur;
      suite = page.suite;
    }
    expect(vus).toEqual([10, 11, 12, 13, 14, 15, 16]);
    expect(tours).toBe(3);
  });

  it('page exactement pleine : suite false', async () => {
    const page = await make([9000, 9000]).execute({ limite: 2 });
    expect(page).toMatchObject({ curseur: 11, suite: false });
  });

  it('liste vide : rend le curseur reçu, ou 0', async () => {
    const useCase = make([]);
    expect(await useCase.execute({ apres: 42 })).toEqual({
      evenements: [],
      curseur: 42,
      suite: false,
    });
    expect((await useCase.execute({})).curseur).toBe(0);
  });

  it('100 événements par défaut', async () => {
    const page = await make(Array(101).fill(60_000)).execute({});
    expect(page.evenements).toHaveLength(100);
    expect(page.suite).toBe(true);
  });

  it('masque un événement de moins de 2 s, sans annoncer de suite', async () => {
    const page = await make([5000, 500]).execute({});
    expect(ids(page)).toEqual([10]);
    expect(page).toMatchObject({ curseur: 10, suite: false });
  });

  it('s’arrête au premier trop récent : le curseur ne saute jamais un id plus petit', async () => {
    // id 11 enregistré après l'id 12 (deux matchs, transactions croisées).
    const page = await make([5000, 1900, 2100]).execute({});
    expect(ids(page)).toEqual([10]);
    expect(page.curseur).toBe(10);
  });

  it('filtre par match', async () => {
    const page = await make([9000, 9000, 9000], [12, 13, 12]).execute({
      numMatch: 12,
    });
    expect(ids(page)).toEqual([10, 12]);
  });
});
