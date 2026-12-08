import { EntreeMatchsParEquipe, matchsParEquipe } from './matchs-par-equipe';

/**
 * Spec ux-infos-coherence-avec-formule R1 (Arch D1) : nombre de matchs joués par
 * une équipe sur tout le tournoi, du parcours le plus court au plus long.
 */

type Groupe = EntreeMatchsParEquipe['groupes'][number];
type Lien = EntreeMatchsParEquipe['liens'][number];

const PHASES = [
  { id: 1, ordre: 1 },
  { id: 2, ordre: 2 },
  { id: 3, ordre: 3 },
];

const g = (
  id: number,
  phaseId: number,
  nbPlaces: number,
  formule: Groupe['formule'] = 'CHAMPIONNAT',
): Groupe => ({ id, phaseId, nbPlaces, formule });

const lie = (source: number, rang: number, cible: number): Lien => ({
  groupeSourceId: source,
  rangSource: rang,
  etat: 'LIE',
  groupeCibleId: cible,
});

const elimine = (source: number, rang: number): Lien => ({
  groupeSourceId: source,
  rangSource: rang,
  etat: 'ELIMINE',
  groupeCibleId: null,
});

function entree(
  partial: Partial<EntreeMatchsParEquipe> = {},
): EntreeMatchsParEquipe {
  return {
    phases: PHASES,
    groupes: [],
    liens: [],
    matchsParGroupe: new Map(),
    ...partial,
  };
}

/**
 * Formule 2027 type : 2 poules de 6 (championnat) ; 1er-2e → demis, 3e → match 5e,
 * 4e → match 7e, 5e → match 9e, 6e → match 11e ; demis → finale / petite finale.
 */
function formule2027(): EntreeMatchsParEquipe {
  const groupes = [
    g(1, 1, 6),
    g(2, 1, 6),
    g(10, 2, 2), // demi 1
    g(11, 2, 2), // demi 2
    g(12, 2, 2), // match 5e
    g(13, 2, 2), // match 7e
    g(14, 2, 2), // match 9e
    g(15, 2, 2), // match 11e
    g(20, 3, 2), // finale
    g(21, 3, 2), // petite finale
  ];
  const liens = [
    lie(1, 1, 10),
    lie(1, 2, 11),
    lie(2, 1, 11),
    lie(2, 2, 10),
    ...[1, 2].flatMap((p) => [
      lie(p, 3, 12),
      lie(p, 4, 13),
      lie(p, 5, 14),
      lie(p, 6, 15),
    ]),
    lie(10, 1, 20),
    lie(11, 1, 20),
    lie(10, 2, 21),
    lie(11, 2, 21),
  ];
  return entree({ groupes, liens });
}

describe('matchsParEquipe (ux-infos-coherence-avec-formule, D1)', () => {
  it('formule 2027 sans matchs générés : 5 matchs de poule + 1 ou 2 de phase finale → 6 à 7', () => {
    expect(matchsParEquipe(formule2027())).toEqual({ min: 6, max: 7 });
  });

  it('championnat seul, sans lien : nbPlaces − 1 pour tous', () => {
    expect(matchsParEquipe(entree({ groupes: [g(1, 1, 4)] }))).toEqual({
      min: 3,
      max: 3,
    });
  });

  it('rang éliminé (ELIMINE) ou sans lien : le parcours s’arrête au groupe', () => {
    const e = entree({
      groupes: [g(1, 1, 3), g(2, 2, 2)],
      liens: [lie(1, 1, 2), elimine(1, 2)], // rang 3 : aucun lien
    });
    expect(matchsParEquipe(e)).toEqual({ min: 2, max: 3 });
  });

  it('lien NON_DEFINI : ignoré comme un rang sans suite', () => {
    const e = entree({
      groupes: [g(1, 1, 2), g(2, 2, 2)],
      liens: [
        {
          groupeSourceId: 1,
          rangSource: 1,
          etat: 'NON_DEFINI',
          groupeCibleId: 2,
        },
      ],
    });
    // Le groupe 2 n'a pas de lien LIE entrant : groupe d'entrée de la phase 2, ignoré
    // car la phase 1 (ordre plus petit) en contient un.
    expect(matchsParEquipe(e)).toEqual({ min: 1, max: 1 });
  });

  it('matchs générés : 2 × matchs / nbPlaces, arrondi bas pour le min et haut pour le max', () => {
    // Ronde suisse à 5 équipes, 2 tours : 5 matchs (une équipe exemptée par tour).
    const e = entree({
      groupes: [g(1, 1, 5, 'RONDE_SUISSE')],
      matchsParGroupe: new Map([[1, 5]]),
    });
    expect(matchsParEquipe(e)).toEqual({ min: 2, max: 2 });
    const impair = entree({
      groupes: [g(1, 1, 5, 'RONDE_SUISSE')],
      matchsParGroupe: new Map([[1, 4]]),
    });
    expect(matchsParEquipe(impair)).toEqual({ min: 1, max: 2 });
  });

  it('matchs générés prioritaires sur la formule théorique', () => {
    const e = formule2027();
    e.groupes = e.groupes.map((x) =>
      x.id === 1 ? { ...x, formule: 'RONDE_SUISSE' as const } : x,
    );
    e.matchsParGroupe = new Map([[1, 12]]); // 4 matchs par équipe
    expect(matchsParEquipe(e)).toEqual({ min: 5, max: 7 });
  });

  it('ronde suisse non générée : nombre de matchs inconnu → null', () => {
    const e = formule2027();
    e.groupes = e.groupes.map((x) =>
      x.id === 1 ? { ...x, formule: 'RONDE_SUISSE' as const } : x,
    );
    expect(matchsParEquipe(e)).toBeNull();
  });

  it('décompte à 0 : traité comme non généré (repli sur la formule)', () => {
    const e = formule2027();
    e.matchsParGroupe = new Map([[1, 0]]);
    expect(matchsParEquipe(e)).toEqual({ min: 6, max: 7 });
  });

  it('cycle dans le graphe → null', () => {
    const e = formule2027();
    e.liens = [...e.liens, lie(20, 1, 10)];
    expect(matchsParEquipe(e)).toBeNull();
  });

  it('aucun groupe sans lien entrant → null', () => {
    const e = entree({
      groupes: [g(1, 1, 2), g(2, 1, 2)],
      liens: [lie(1, 1, 2), lie(2, 1, 1)],
    });
    expect(matchsParEquipe(e)).toBeNull();
  });

  it('aucun groupe (legacy) → null', () => {
    expect(matchsParEquipe(entree())).toBeNull();
  });

  it('liens vers un groupe inconnu ignorés ; doublon de rang : le premier lien fait foi', () => {
    const e = entree({
      groupes: [g(1, 1, 2), g(2, 2, 2), g(3, 2, 4)],
      liens: [lie(1, 1, 99), lie(1, 2, 2), lie(1, 2, 3)],
    });
    // Rang 1 → groupe 99 inconnu (fin) ; rang 2 → groupe 2 (1 match), pas le groupe 3.
    expect(matchsParEquipe(e)).toEqual({ min: 1, max: 2 });
  });

  it('groupe à 0 place : 0 match, sans planter', () => {
    expect(matchsParEquipe(entree({ groupes: [g(1, 1, 0)] }))).toEqual({
      min: 0,
      max: 0,
    });
  });

  it('plusieurs groupes d’entrée de tailles différentes : min et max sur l’ensemble', () => {
    const e = entree({ groupes: [g(1, 1, 3), g(2, 1, 5)] });
    expect(matchsParEquipe(e)).toEqual({ min: 2, max: 4 });
  });

  it('groupe d’entrée dans une phase sans ordre connu : ignoré au profit de la phase connue', () => {
    const e = entree({
      phases: [{ id: 1, ordre: 1 }],
      groupes: [g(1, 1, 3), g(2, 9, 5)],
    });
    expect(matchsParEquipe(e)).toEqual({ min: 2, max: 2 });
  });
});
