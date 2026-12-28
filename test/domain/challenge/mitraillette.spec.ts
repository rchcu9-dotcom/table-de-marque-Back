import {
  BUTS_MAX,
  classerGammes,
  classerMitraillette,
  controlerButs,
  etatDepuisTraces,
  fileMitraillette,
  ordreMitraillette,
  resultatMitrailletteMs,
  type EtatMitraillette,
  type GardienMitraillette,
  type LigneTraceMitraillette,
} from '@/domain/challenge/services/mitraillette';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — mitraillette (critères 2 et 3).

const A_PASSER: EtatMitraillette = { statut: 'A_PASSER' };
const buts = (n: number): EtatMitraillette => ({ statut: 'SAISI', buts: n });
const gardien = (
  taJoueurId: number,
  tempsGammesMs: number | null,
  etat: EtatMitraillette = A_PASSER,
  p: Partial<GardienMitraillette> = {},
): GardienMitraillette => ({
  taJoueurId, taEquipeId: taJoueurId, numero: taJoueurId, prenom: 'P', nom: `N${taJoueurId}`, tempsGammesMs, etat, ...p,
});
const ids = (g: GardienMitraillette[]) => g.map((x) => x.taJoueurId);

describe('ordre de passage', () => {
  it('critère 2 : du dernier au premier du classement des gammes du J1', () => {
    const g = [gardien(1, 30_000), gardien(2, 20_000), gardien(3, 40_000), gardien(4, 25_000)];
    expect(ids(classerGammes(g))).toEqual([2, 4, 1, 3]);
    expect(ids(ordreMitraillette(g))).toEqual([3, 1, 4, 2]);
    expect(ids(g)).toEqual([1, 2, 3, 4]); // entrée non modifiée
  });

  it('critère 2 : inverse strict même avec des égalités (nom, prénom, id) et des gardiens sans temps', () => {
    const g = [
      gardien(9, 20_000, A_PASSER, { nom: 'Émile', prenom: 'Zoé' }),
      gardien(8, 20_000, A_PASSER, { nom: 'Emile', prenom: 'Zoé' }),
      gardien(5, 20_000, A_PASSER, { nom: 'Durand', prenom: 'Zoé' }),
      gardien(6, 20_000, A_PASSER, { nom: 'Durand', prenom: 'Ana' }),
      gardien(7, 20_000, A_PASSER, { nom: 'Durand', prenom: 'Ana' }),
      gardien(1, null),
    ];
    expect(ids(classerGammes(g))).toEqual([6, 7, 5, 8, 9, 1]);
    expect(ids(ordreMitraillette(g))).toEqual(ids(classerGammes(g)).reverse());
    expect(ids(ordreMitraillette([...g].reverse()))).toEqual(ids(ordreMitraillette(g)));
  });
});

describe('fileMitraillette', () => {
  it('en piste = premier « à passer » : passés et absents sont sautés', () => {
    const g = [gardien(1, 10_000), gardien(2, 20_000), gardien(3, 30_000, { statut: 'ABSENT' }), gardien(4, 40_000, buts(0)), gardien(5, 50_000)];
    expect(fileMitraillette(g)).toEqual({ enPiste: 5, suivant: 2, restants: 3, passes: 1, total: 5 });
  });

  it('dernier gardien, fin de l’épreuve, aucun gardien', () => {
    expect(fileMitraillette([gardien(1, 10_000), gardien(2, 20_000, buts(3))])).toMatchObject({ enPiste: 1, suivant: null, restants: 1 });
    expect(fileMitraillette([gardien(1, 10_000, buts(1)), gardien(2, 20_000, { statut: 'ABSENT' })])).toEqual({ enPiste: null, suivant: null, restants: 0, passes: 1, total: 2 });
    expect(fileMitraillette([])).toEqual({ enPiste: null, suivant: null, restants: 0, passes: 0, total: 0 });
  });

  it('correction d’un temps de gammes en cours d’épreuve : seuls les restants sont réordonnés', () => {
    const g = [gardien(1, 10_000), gardien(2, 20_000), gardien(3, 30_000, buts(2))];
    expect(fileMitraillette(g).enPiste).toBe(2);
    g[0] = gardien(1, 25_000);
    expect(fileMitraillette(g)).toMatchObject({ enPiste: 1, suivant: 2, passes: 1 });
  });
});

describe('classement', () => {
  it('buts × pénalité ; à égalité le meilleur temps aux gammes ; absents et non passés exclus', () => {
    const g = [
      gardien(1, 30_000, buts(2)),
      gardien(2, 20_000, buts(2)),
      gardien(3, null, buts(2)),
      gardien(4, 40_000, buts(0)),
      gardien(5, 10_000),
      gardien(6, 11_000, { statut: 'ABSENT' }),
    ];
    expect(classerMitraillette(g, 5).map((c) => [c.rang, c.gardien.taJoueurId, c.buts, c.resultatMs])).toEqual([
      [1, 4, 0, 0], [2, 2, 2, 10_000], [3, 1, 2, 10_000], [4, 3, 2, 10_000],
    ]);
  });

  it('critère 3 : passer de 5 à 4 s recalcule tous les résultats', () => {
    const g = [gardien(1, 30_000, buts(3)), gardien(2, 20_000, buts(1))];
    expect(classerMitraillette(g, 5).map((c) => c.resultatMs)).toEqual([5_000, 15_000]);
    expect(classerMitraillette(g, 4).map((c) => c.resultatMs)).toEqual([4_000, 12_000]);
  });

  it('pénalité à 0 : tous à égalité, les gammes départagent', () => {
    const g = [gardien(1, 30_000, buts(0)), gardien(2, 20_000, buts(9))];
    expect(classerMitraillette(g, 0).map((c) => c.gardien.taJoueurId)).toEqual([2, 1]);
    expect(resultatMitrailletteMs(9, 0)).toBe(0);
  });
});

describe('controlerButs', () => {
  it.each([0, 1, BUTS_MAX])('accepte %s', (v) => expect(controlerButs(v)).toEqual({ ok: true, buts: v }));
  it.each([-1, 51, 1.5, NaN, Infinity, '3', null, undefined])('refuse %s', (v) =>
    expect(controlerButs(v)).toMatchObject({ ok: false, code: 'BUTS_INVALIDES' }),
  );
});

describe('etatDepuisTraces', () => {
  const ligne = (id: number, nature: string, p: Partial<LigneTraceMitraillette> = {}): LigneTraceMitraillette => ({
    id, taJoueurId: 1, nature, annuleId: null, detailsJson: null, ...p,
  });
  const resultat = (id: number, n: number) => ligne(id, 'RESULTAT', { detailsJson: `{"buts":${n}}` });
  const etat = (...l: LigneTraceMitraillette[]) => etatDepuisTraces(l).get(1);

  it('0 but est bien « saisi » ; sans trace, aucune entrée', () => {
    expect(etat(resultat(1, 0))).toEqual({ statut: 'SAISI', buts: 0 });
    expect(etat()).toBeUndefined();
  });

  it('la dernière saisie l’emporte, quel que soit l’ordre des lignes', () => {
    expect(etat(resultat(3, 7), resultat(1, 2))).toEqual({ statut: 'SAISI', buts: 7 });
  });

  it('annulation : retour à la saisie précédente, ou à « à passer »', () => {
    const annule = (id: number, annuleId: number) => ligne(id, 'ANNULATION', { annuleId });
    expect(etat(resultat(1, 2), resultat(2, 7), annule(3, 2))).toEqual({ statut: 'SAISI', buts: 2 });
    expect(etat(resultat(1, 2), annule(2, 1))).toBeUndefined();
  });

  it('absent, puis « Le faire passer »', () => {
    expect(etat(ligne(1, 'ABSENT'))).toEqual({ statut: 'ABSENT' });
    expect(etat(ligne(1, 'ABSENT'), ligne(2, 'PRESENT'))).toEqual(A_PASSER);
  });

  it.each([null, '{oups', '{}', '{"buts":99}'])('détails illisibles (%s) : à passer, sans lever', (detailsJson) => {
    expect(etat(ligne(1, 'RESULTAT', { detailsJson }))).toEqual(A_PASSER);
  });
});
