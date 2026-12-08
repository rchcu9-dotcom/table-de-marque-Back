import {
  libellePerdant,
  libelleRang,
  libelleVainqueur,
} from './libelles-placeholder';

/** Spec ux-libelles-placeholders-groupes-statuts — R1 (Arch D3). */
describe('libelles-placeholder', () => {
  it('libelleRang : « 1er » pour le premier, « Ne » ensuite, sans « Groupe »', () => {
    expect(libelleRang(1, 'Poule A')).toBe('1er Poule A');
    expect(libelleRang(2, 'Poule B')).toBe('2e Poule B');
    expect(libelleRang(10, 'Poule C')).toBe('10e Poule C');
  });

  it('libelleVainqueur / libellePerdant : nom du groupe tel quel', () => {
    expect(libelleVainqueur('Demi-finale 1')).toBe('Vainqueur Demi-finale 1');
    expect(libellePerdant('Demi-finale 2')).toBe('Perdant Demi-finale 2');
  });

  it('normalise les espaces du nom de groupe', () => {
    expect(libelleRang(1, '  Poule   A ')).toBe('1er Poule A');
    expect(libelleVainqueur(' Demi  1')).toBe('Vainqueur Demi 1');
  });

  it('un groupe nommé « Groupe 1 » garde son nom', () => {
    expect(libelleRang(1, 'Groupe 1')).toBe('1er Groupe 1');
    expect(libellePerdant('Groupe 2')).toBe('Perdant Groupe 2');
  });
});
