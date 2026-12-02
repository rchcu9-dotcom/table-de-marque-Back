import {
  estEnCours,
  estTransitionBasculeAutorisee,
  ORDRE_BASCULE,
  StatutBascule,
} from './bascule-saison.entity';

describe('bascule-saison.entity (B5)', () => {
  it('ORDRE_BASCULE suit le cycle DUMP_OK → PURGEE → EQUIPES_SYNCHRONISEES → TERMINEE', () => {
    expect(ORDRE_BASCULE).toEqual([
      'DUMP_OK',
      'PURGEE',
      'EQUIPES_SYNCHRONISEES',
      'TERMINEE',
    ]);
  });

  it.each<[StatutBascule, StatutBascule, boolean]>([
    ['DUMP_OK', 'PURGEE', true],
    ['DUMP_OK', 'ABANDONNEE', true],
    ['DUMP_OK', 'EQUIPES_SYNCHRONISEES', false],
    ['PURGEE', 'EQUIPES_SYNCHRONISEES', true],
    ['PURGEE', 'ABANDONNEE', false],
    ['EQUIPES_SYNCHRONISEES', 'EQUIPES_SYNCHRONISEES', true],
    ['EQUIPES_SYNCHRONISEES', 'TERMINEE', true],
    ['TERMINEE', 'DUMP_OK', false],
    ['ABANDONNEE', 'PURGEE', false],
  ])('%s → %s : %s', (de, vers, attendu) => {
    expect(estTransitionBasculeAutorisee(de, vers)).toBe(attendu);
  });

  it('estEnCours : vrai tant que la bascule n’est ni terminée ni abandonnée', () => {
    expect(estEnCours('DUMP_OK')).toBe(true);
    expect(estEnCours('PURGEE')).toBe(true);
    expect(estEnCours('EQUIPES_SYNCHRONISEES')).toBe(true);
    expect(estEnCours('TERMINEE')).toBe(false);
    expect(estEnCours('ABANDONNEE')).toBe(false);
  });
});
