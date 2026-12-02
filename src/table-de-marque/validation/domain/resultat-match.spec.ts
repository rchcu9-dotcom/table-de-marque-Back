import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ETATS_BLOQUANT_REOUVERTURE,
  initialesValides,
  MOTIF_MAX,
  MOTIF_MIN,
  normaliserInitiales,
  variation,
} from './resultat-match';
import { ValiderResultatDto } from '../application/dto/valider-resultat.dto';
import { RouvrirResultatDto } from '../application/dto/rouvrir-resultat.dto';

// Spec tdm-validation-resultat-et-impact §2.1, §2.4, track A4.1.

describe('resultat-match (règles pures)', () => {
  it.each([
    ['JD', true],
    ['abc', true],
    ['ÉLÈA', true],
    [' jd ', true],
    ['J', false],
    ['ABCDE', false],
    ['J1', false],
    ['J-D', false],
    ['', false],
  ])('initialesValides(%p) → %p', (s, attendu) => {
    expect(initialesValides(s)).toBe(attendu);
  });

  it('normaliserInitiales : trim et majuscules', () => {
    expect(normaliserInitiales(' jé ')).toBe('JÉ');
  });

  it.each([
    [null, 1, 'nouveau'],
    [3, 1, 'monte'],
    [1, 3, 'descend'],
    [2, 2, 'stable'],
  ] as const)('variation(%p → %p) = %s', (avant, apres, attendu) => {
    expect(variation(avant, apres)).toBe(attendu);
  });

  it('réouverture bloquée à partir de EN_COURS ; ANNONCE et PLANIFIE ne bloquent pas', () => {
    expect([...ETATS_BLOQUANT_REOUVERTURE].sort()).toEqual(['EN_COURS', 'EN_PAUSE', 'TERMINE', 'VALIDE']);
    expect(ETATS_BLOQUANT_REOUVERTURE.has('ANNONCE')).toBe(false);
    expect(ETATS_BLOQUANT_REOUVERTURE.has('PLANIFIE')).toBe(false);
  });

  it('motif : 5 à 500 caractères', () => {
    expect([MOTIF_MIN, MOTIF_MAX]).toEqual([5, 500]);
  });
});

describe('ValiderResultatDto', () => {
  const erreurs = async (body: object) =>
    (await validate(plainToInstance(ValiderResultatDto, body))).map((e) => e.property);

  it('initiales normalisées en majuscules', () => {
    expect(plainToInstance(ValiderResultatDto, { initiales: ' jd ' }).initiales).toBe('JD');
  });

  it.each([{ initiales: 'JD' }, { initiales: 'JD', vainqueurTabEquipeId: 7 }, { initiales: 'JD', vainqueurTabEquipeId: null }])(
    'valide : %j',
    async (body) => {
      expect(await erreurs(body)).toEqual([]);
    },
  );

  it.each([
    [{}, 'initiales'],
    [{ initiales: 12 }, 'initiales'],
    [{ initiales: 'J' }, 'initiales'],
    [{ initiales: 'JD', vainqueurTabEquipeId: 0 }, 'vainqueurTabEquipeId'],
    [{ initiales: 'JD', vainqueurTabEquipeId: 1.5 }, 'vainqueurTabEquipeId'],
  ])('invalide : %j (%s)', async (body, propriete) => {
    expect(await erreurs(body)).toContain(propriete);
  });

  it("message explicite pour les initiales", async () => {
    const [e] = await validate(plainToInstance(ValiderResultatDto, { initiales: 'X' }));
    expect(Object.values(e.constraints!)).toContain("Initiales de l'arbitre : 2 à 4 lettres.");
  });
});

describe('RouvrirResultatDto', () => {
  const erreurs = async (body: object) => validate(plainToInstance(RouvrirResultatDto, body));

  it('motif trimé ; 5 caractères après trim acceptés', async () => {
    const dto = plainToInstance(RouvrirResultatDto, { motif: '  abcde  ' });
    expect(dto.motif).toBe('abcde');
    expect(await validate(dto)).toEqual([]);
  });

  it.each([{}, { motif: '   abcd   ' }, { motif: 'x'.repeat(501) }, { motif: 42 }])('refusé : %j', async (body) => {
    expect((await erreurs(body)).length).toBeGreaterThan(0);
  });

  it('message explicite pour un motif trop court', async () => {
    const [e] = await erreurs({ motif: 'abc' });
    expect(Object.values(e.constraints!)).toContain('Motif obligatoire : 5 caractères au moins.');
  });
});
