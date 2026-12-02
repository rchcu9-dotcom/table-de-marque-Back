import { PrismaMatchLiveRepository } from './prisma-match-live.repository';
import { MatchLive } from '../../domain/entities/match-live.entity';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';

// Spec tdm-validation-resultat-et-impact, track A3 : les 3 colonnes de validation sont lues,
// jamais écrites par upsert (un upsert de chrono ne doit pas effacer une validation).

const T = new Date('2027-05-15T10:42:00.000Z');
const row = (overrides: Record<string, unknown> = {}) => ({
  numMatch: 29,
  etat: 'VALIDE',
  tempsEcouleSecondes: 1620,
  chronoEnCours: false,
  chronoDerniereMajAt: null,
  score1Cache: 3,
  score2Cache: 1,
  createdAt: T,
  updatedAt: T,
  valideParInitiales: 'JD',
  valideAt: T,
  vainqueurTabEquipeId: null,
  ...overrides,
});

function make(r = row()) {
  const prisma = {
    matchLive: {
      findUnique: jest.fn().mockResolvedValue(r),
      upsert: jest.fn().mockResolvedValue(r),
    },
  };
  return { prisma, repo: new PrismaMatchLiveRepository(prisma as any) };
}

describe('PrismaMatchLiveRepository — colonnes de validation', () => {
  it('findByNumMatch : la validation est mappée (initiales, date, tirs au but)', async () => {
    const { repo } = make(row({ vainqueurTabEquipeId: 7 }));

    const live = await repo.findByNumMatch(29);

    expect(live!.etat).toBe(MatchLiveEtat.VALIDE);
    expect(live!.validation).toEqual({ initiales: 'JD', valideAt: T, vainqueurTabEquipeId: 7 });
  });

  it('sans valide_at ni initiales : validation null', async () => {
    const { repo } = make(row({ etat: 'TERMINE', valideParInitiales: null, valideAt: null }));
    expect((await repo.findByNumMatch(29))!.validation).toBeNull();
  });

  it("upsert n'écrit jamais les colonnes de validation, ni en création ni en mise à jour", async () => {
    const { prisma, repo } = make();
    const entite = new MatchLive(29, MatchLiveEtat.VALIDE, 1620, false, null, 3, 1, T, T, {
      initiales: 'ZZ',
      valideAt: T,
      vainqueurTabEquipeId: 7,
    });

    const resultat = await repo.upsert(entite);

    const { create, update } = prisma.matchLive.upsert.mock.calls[0][0];
    for (const data of [create, update]) {
      expect(Object.keys(data)).not.toEqual(
        expect.arrayContaining(['valideParInitiales']),
      );
      expect(data).not.toHaveProperty('valideParInitiales');
      expect(data).not.toHaveProperty('valideAt');
      expect(data).not.toHaveProperty('vainqueurTabEquipeId');
      expect(data).not.toHaveProperty('validation');
    }
    // La validation renvoyée est celle de la base (JD), pas celle de l'entité passée.
    expect(resultat.validation?.initiales).toBe('JD');
  });
});
