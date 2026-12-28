import { joueur } from '../application/__fixtures__/challenge-saisie.fixtures';
import {
  construireFicheJoueur,
  etatAtelierChamp,
  joueursChampPasses,
} from './fiche-joueur';
import {
  cleSaisie,
  type DernieresSaisies,
} from './repositories/challenge-saisie.repository';

const champ = (p: Parameters<typeof joueur>[0]) =>
  joueur({ position: 'ATT', ...p });

describe('construireFicheJoueur (feature 1)', () => {
  it('joueur vierge (perfs vides 2027) : 3 ateliers à passer, non passé', () => {
    const f = construireFicheJoueur(
      champ({ id: 7, numero: 12, prenom: 'Léo', nom: 'Roux' }),
      new Map(),
      5,
    );
    expect(f).toEqual({
      taJoueurId: 7,
      numero: 12,
      prenom: 'Léo',
      nom: 'Roux',
      vitesse: { statut: 'A_PASSER', saisieId: null, tempsMs: null },
      tir: { statut: 'A_PASSER', saisieId: null, tirs: null, total: null },
      glisse: {
        statut: 'A_PASSER',
        saisieId: null,
        tempsMs: null,
        portes: null,
        resultatMs: null,
      },
      passe: false,
    });
  });

  it('valeurs retenues lues dans ta_joueurs, saisieId de la dernière trace RESULTAT', () => {
    const d: DernieresSaisies = new Map([
      [cleSaisie(7, 'vitesse'), { nature: 'RESULTAT', saisieId: 41 }],
      [cleSaisie(7, 'glisse'), { nature: 'RESULTAT', saisieId: 43 }],
    ]);
    const f = construireFicheJoueur(
      champ({
        id: 7,
        timeVitesse: 14_660,
        tir1: 0,
        tir2: 3,
        tir3: 2,
        timeSlalom: 18_200,
        nbPortes: 2,
      }),
      d,
      5,
    );
    expect(f.vitesse).toEqual({
      statut: 'SAISI',
      saisieId: 41,
      tempsMs: 14_660,
    });
    // Tir saisi sans trace (donnée importée) : saisieId null.
    expect(f.tir).toEqual({
      statut: 'SAISI',
      saisieId: null,
      tirs: [0, 3, 2],
      total: 5,
    });
    expect(f.glisse).toEqual({
      statut: 'SAISI',
      saisieId: 43,
      tempsMs: 18_200,
      portes: 2,
      resultatMs: 28_200,
    });
    expect(f.passe).toBe(true);
  });

  it('un tir à 0 sur les 3 est un vrai résultat (total 0)', () => {
    const f = construireFicheJoueur(
      champ({ id: 7, tir1: 0, tir2: 0, tir3: 0 }),
      new Map(),
      5,
    );
    expect(f.tir).toMatchObject({ statut: 'SAISI', tirs: [0, 0, 0], total: 0 });
  });

  it('tirs partiellement NULL (legacy) : comptés 0', () => {
    const f = construireFicheJoueur(champ({ id: 7, tir1: 2 }), new Map(), 5);
    expect(f.tir).toMatchObject({ tirs: [2, 0, 0], total: 2 });
  });

  it('la pénalité porte de l’édition s’applique au résultat retenu (critère 2)', () => {
    const j = champ({ id: 7, timeSlalom: 18_200, nbPortes: 2 });
    expect(construireFicheJoueur(j, new Map(), 3).glisse.resultatMs).toBe(
      24_200,
    );
  });

  it('NB_PORTES seul ne vaut pas saisie ; portes négatives ramenées à 0', () => {
    expect(
      construireFicheJoueur(champ({ id: 7, nbPortes: 3 }), new Map(), 5).glisse
        .statut,
    ).toBe('A_PASSER');
    const f = construireFicheJoueur(
      champ({ id: 7, timeSlalom: 20_000, nbPortes: -2 }),
      new Map(),
      5,
    );
    expect(f.glisse).toMatchObject({ portes: 0, resultatMs: 20_000 });
  });

  it('absent à un atelier : statut ABSENT avec l’id de la trace ; un résultat prime sur l’absence', () => {
    const d: DernieresSaisies = new Map([
      [cleSaisie(7, 'vitesse'), { nature: 'ABSENT', saisieId: 5 }],
      [cleSaisie(7, 'tir'), { nature: 'ABSENT', saisieId: 6 }],
      [cleSaisie(7, 'glisse'), { nature: 'PRESENT', saisieId: 7 }],
    ]);
    const f = construireFicheJoueur(
      champ({ id: 7, tir1: 1, tir2: 1, tir3: 1 }),
      d,
      5,
    );
    expect(f.vitesse).toMatchObject({ statut: 'ABSENT', saisieId: 5 });
    expect(f.tir).toMatchObject({ statut: 'SAISI', saisieId: null });
    expect(f.glisse).toMatchObject({ statut: 'A_PASSER', saisieId: null });
    expect(f.passe).toBe(false);
  });

  it('passé = chaque atelier saisi ou absent', () => {
    const d: DernieresSaisies = new Map([
      [cleSaisie(7, 'vitesse'), { nature: 'ABSENT', saisieId: 1 }],
      [cleSaisie(7, 'tir'), { nature: 'ABSENT', saisieId: 2 }],
      [cleSaisie(7, 'glisse'), { nature: 'ABSENT', saisieId: 3 }],
    ]);
    expect(construireFicheJoueur(champ({ id: 7 }), d, 5).passe).toBe(true);
  });

  it('joueursChampPasses et etatAtelierChamp', () => {
    expect(joueursChampPasses([])).toBe(true);
    expect(joueursChampPasses([{ passe: true }, { passe: false }])).toBe(false);
    const f = construireFicheJoueur(
      champ({ id: 7, timeVitesse: 9_000 }),
      new Map(),
      5,
    );
    expect(etatAtelierChamp(f, 'vitesse')).toBe(f.vitesse);
  });
});
