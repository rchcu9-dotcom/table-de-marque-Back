import { melanger, mulberry32 } from './prng';

describe('prng', () => {
  it('même graine → même suite', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const suiteA = Array.from({ length: 20 }, () => a());
    const suiteB = Array.from({ length: 20 }, () => b());
    expect(suiteA).toEqual(suiteB);
  });

  it('graines différentes → suites différentes', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(Array.from({ length: 5 }, () => a())).not.toEqual(
      Array.from({ length: 5 }, () => b()),
    );
  });

  it('produit des nombres dans [0, 1)', () => {
    const r = mulberry32(123456);
    for (let i = 0; i < 1000; i++) {
      const x = r();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('accepte une graine négative ou non entière sans planter (conversion uint32)', () => {
    expect(() => mulberry32(-5)()).not.toThrow();
    expect(mulberry32(-5)()).toBe(mulberry32(-5)());
  });

  it('melanger rend une permutation sans modifier l’entrée, déterministe à graine fixe', () => {
    const entree = [1, 2, 3, 4, 5, 6, 7, 8];
    const copie = [...entree];
    const m1 = melanger(entree, mulberry32(9));
    const m2 = melanger(entree, mulberry32(9));
    expect(entree).toEqual(copie);
    expect([...m1].sort()).toEqual(copie);
    expect(m1).toEqual(m2);
  });

  it('melanger d’une liste vide ou d’un élément', () => {
    expect(melanger([], mulberry32(1))).toEqual([]);
    expect(melanger(['x'], mulberry32(1))).toEqual(['x']);
  });
});
