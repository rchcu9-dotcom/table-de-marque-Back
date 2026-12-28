import { ClassementService } from '@/domain/challenge/services/classement.service';
import { Atelier } from '@/domain/challenge/entities/atelier.entity';
import {
  PENALITE_PORTE_DEFAUT_MS,
  TentativeAtelier,
} from '@/domain/challenge/entities/tentative-atelier.entity';

const glisse = (joueurId: string, tempsMs: number, penalites: number, penaliteMs?: number) =>
  new TentativeAtelier(
    `t-${joueurId}`,
    'atelier-glisse',
    joueurId,
    'glisse_crosse',
    { type: 'glisse_crosse', tempsMs, penalites, ...(penaliteMs !== undefined ? { penaliteMs } : {}) },
    new Date(),
  );

describe('ClassementService : pénalité par porte de l’édition (feature 1, critère 2)', () => {
  const service = new ClassementService();
  const atelier = new Atelier('atelier-glisse', 'Glisse', 'glisse_crosse', 'J1', 3);

  it('défaut 5 s par porte quand penaliteMs est absent', () => {
    expect(PENALITE_PORTE_DEFAUT_MS).toBe(5_000);
    const r = service.compute(atelier, [glisse('a', 18_200, 2)]);
    expect(r[0].score).toBe(28_200);
    expect(r[0].extra).toEqual({ tempsMs: 18_200, penalites: 2 });
  });

  it('pénalité 3 s : résultat recalculé et ordre modifié', () => {
    const t5 = [glisse('a', 18_000, 2), glisse('b', 25_000, 0)];
    expect(service.compute(atelier, t5).map((e) => e.joueurId)).toEqual(['b', 'a']); // 28 s > 25 s
    const t3 = [glisse('a', 18_000, 2, 3_000), glisse('b', 25_000, 0, 3_000)];
    const r = service.compute(atelier, t3);
    expect(r.map((e) => [e.joueurId, e.score])).toEqual([
      ['a', 24_000],
      ['b', 25_000],
    ]);
    expect(r[0].extra).toEqual({ tempsMs: 18_000, penalites: 2, penaliteMs: 3_000 });
  });

  it('pénalité 0 : temps brut', () => {
    expect(service.compute(atelier, [glisse('a', 18_000, 4, 0)])[0].score).toBe(18_000);
  });
});
