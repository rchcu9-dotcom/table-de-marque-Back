import {
  annulationPossible,
  DELAI_ANNULATION_MS,
  TOLERANCE_ANNULATION_MS,
} from './annulation';

const T0 = new Date('2027-05-22T10:00:00.000Z');
const apres = (ms: number) => new Date(T0.getTime() + ms);
const base = {
  saisie: { id: 9, nature: 'RESULTAT' as const, saisiLe: T0 },
  derniereDuCouple: 9,
  annulee: false,
  maintenant: apres(3_000),
};

describe('annulationPossible (bandeau « Annuler » 8 s)', () => {
  it('délai affiché 8 s, tolérance réseau 7 s (15 s côté back)', () => {
    expect(DELAI_ANNULATION_MS + TOLERANCE_ANNULATION_MS).toBe(15_000);
  });

  it('RESULTAT ou ABSENT récent, dernière saisie du couple → ok', () => {
    expect(annulationPossible(base)).toEqual({ ok: true });
    expect(
      annulationPossible({
        ...base,
        saisie: { ...base.saisie, nature: 'ABSENT' },
      }),
    ).toEqual({ ok: true });
  });

  it('15 s pile : encore acceptée ; au-delà : ANNULATION_EXPIREE', () => {
    expect(annulationPossible({ ...base, maintenant: apres(15_000) })).toEqual({
      ok: true,
    });
    expect(annulationPossible({ ...base, maintenant: apres(15_001) })).toEqual({
      ok: false,
      code: 'ANNULATION_EXPIREE',
    });
  });

  it('une saisie plus récente du même couple → SAISIE_DEPASSEE', () => {
    expect(annulationPossible({ ...base, derniereDuCouple: 12 })).toEqual({
      ok: false,
      code: 'SAISIE_DEPASSEE',
    });
    expect(annulationPossible({ ...base, derniereDuCouple: null })).toEqual({
      ok: false,
      code: 'SAISIE_DEPASSEE',
    });
  });

  it('déjà annulée → DEJA_ANNULEE (prioritaire sur le délai)', () => {
    expect(
      annulationPossible({ ...base, annulee: true, maintenant: apres(60_000) }),
    ).toEqual({ ok: false, code: 'DEJA_ANNULEE' });
  });

  it.each(['PRESENT', 'ANNULATION'] as const)(
    'nature %s → NON_ANNULABLE',
    (nature) => {
      expect(
        annulationPossible({ ...base, saisie: { ...base.saisie, nature } }),
      ).toEqual({ ok: false, code: 'NON_ANNULABLE' });
    },
  );
});
