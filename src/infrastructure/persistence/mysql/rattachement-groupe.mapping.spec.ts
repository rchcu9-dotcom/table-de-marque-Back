import {
  indexerRattachements,
  phaseLegacyDepuisOrdre,
  RattachementRow,
} from './rattachement-groupe.mapping';

const row = (o: Partial<RattachementRow> = {}): RattachementRow => ({
  num_match: 1,
  groupe_id: 10,
  phase_id: 100,
  code_poule: 'A',
  groupe_nom: 'Poule A',
  phase_nom: 'Brassage',
  phase_ordre: 1,
  phase_ordre_max: 3,
  ...o,
});

describe('phaseLegacyDepuisOrdre', () => {
  it('1re phase = brassage, dernière = finales, sinon qualification', () => {
    expect(phaseLegacyDepuisOrdre(1, 3)).toBe('brassage');
    expect(phaseLegacyDepuisOrdre(2, 3)).toBe('qualification');
    expect(phaseLegacyDepuisOrdre(3, 3)).toBe('finales');
  });

  it('une seule phase : brassage', () => {
    expect(phaseLegacyDepuisOrdre(1, 1)).toBe('brassage');
  });
});

describe('indexerRattachements', () => {
  it('indexe par numéro de match et convertit les bigint', () => {
    const map = indexerRattachements([
      row({
        num_match: BigInt(7),
        groupe_id: BigInt(10),
        phase_id: BigInt(100),
        phase_ordre: BigInt(3),
        phase_ordre_max: BigInt(3),
        groupe_nom: ' Finale ',
        phase_nom: ' Finales ',
      }),
    ]);
    expect(map.get(7)).toEqual({
      groupeId: 10,
      groupeNom: 'Finale',
      phaseId: 100,
      phaseNom: 'Finales',
      codePoule: 'A',
      phase: 'finales',
    });
  });

  it('code_poule vide ou blanc ⇒ null', () => {
    const map = indexerRattachements([
      row({ num_match: 1, code_poule: '  ' }),
      row({ num_match: 2, code_poule: null }),
    ]);
    expect(map.get(1)?.codePoule).toBeNull();
    expect(map.get(2)?.codePoule).toBeNull();
  });

  it('doublon de numéro : la première ligne fait foi', () => {
    const map = indexerRattachements([
      row({ num_match: 1, groupe_id: 10 }),
      row({ num_match: 1, groupe_id: 11 }),
    ]);
    expect(map.size).toBe(1);
    expect(map.get(1)?.groupeId).toBe(10);
  });

  it('null / undefined ⇒ map vide', () => {
    expect(indexerRattachements(null).size).toBe(0);
    expect(indexerRattachements(undefined).size).toBe(0);
  });
});
