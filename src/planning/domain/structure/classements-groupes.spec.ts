import { ClassementPouleEngine } from '@/domain/equipe/services/classement-poule.engine';
import {
  construireClassementsGroupes,
  EntreeClassementsGroupes,
  MatchGroupeClassement,
} from './classements-groupes';

const match = (o: Partial<MatchGroupeClassement>): MatchGroupeClassement => ({
  numMatch: 1,
  groupeId: 1,
  equipeId1: 1,
  equipeId2: 2,
  libelle1: 'Lions',
  libelle2: 'Tigres',
  score: null,
  ...o,
});

const entree = (
  o: Partial<EntreeClassementsGroupes> = {},
): EntreeClassementsGroupes => ({
  groupes: [{ id: 1, nature: 'POULE' }],
  matchs: [],
  nomParEquipeId: new Map([
    [1, 'Lions'],
    [2, 'Tigres'],
    [3, 'Ours'],
  ]),
  logoParNom: (nom) => `logo/${nom}.png`,
  reglesTieBreak: null,
  ...o,
});

const engine = new ClassementPouleEngine();

describe('construireClassementsGroupes', () => {
  it('classe une poule avec le moteur et les noms / logos de ta_equipes', () => {
    const res = construireClassementsGroupes(
      entree({
        matchs: [
          match({
            numMatch: 1,
            equipeId1: 1,
            equipeId2: 2,
            score: { scoreA: 3, scoreB: 1 },
          }),
          match({
            numMatch: 2,
            equipeId1: 2,
            equipeId2: 3,
            libelle1: 'Tigres',
            libelle2: 'Ours',
            score: { scoreA: 2, scoreB: 0 },
          }),
          match({
            numMatch: 3,
            equipeId1: 1,
            equipeId2: 3,
            libelle1: 'Lions',
            libelle2: 'Ours',
            score: { scoreA: 1, scoreB: 1 },
          }),
        ],
      }),
      engine,
    );

    expect(res).toHaveLength(1);
    expect(res[0].groupeId).toBe(1);
    expect(res[0].complet).toBe(true);
    expect(res[0].equipes.map((l) => [l.rang, l.nom])).toEqual([
      [1, 'Lions'],
      [2, 'Tigres'],
      [3, 'Ours'],
    ]);
    expect(res[0].equipes[0]).toMatchObject({
      equipeId: 1,
      logoUrl: 'logo/Lions.png',
      joues: 2,
      victoires: 1,
      nuls: 1,
      defaites: 0,
      bp: 4,
      bc: 2,
      diff: 2,
      enAttente: false,
    });
  });

  it('ignore les groupes qui ne sont pas des poules et ceux sans match', () => {
    const res = construireClassementsGroupes(
      entree({
        groupes: [
          { id: 1, nature: 'FINALE' },
          { id: 2, nature: null },
          { id: 3, nature: 'POULE_CLASSEMENT' },
          { id: 4, nature: 'POULE' },
        ],
        matchs: [
          match({ groupeId: 1 }),
          match({ groupeId: 2 }),
          match({ groupeId: 3 }),
        ],
      }),
      engine,
    );
    expect(res.map((c) => c.groupeId)).toEqual([3]);
  });

  it('places non résolues : lignes en attente dédoublonnées, après les équipes classées', () => {
    const res = construireClassementsGroupes(
      entree({
        matchs: [
          match({
            numMatch: 1,
            equipeId1: 1,
            equipeId2: null,
            libelle2: '1er Poule A',
          }),
          match({
            numMatch: 2,
            equipeId1: null,
            equipeId2: 1,
            libelle1: '  1er   poule A ',
            libelle2: 'Lions',
          }),
          match({
            numMatch: 3,
            equipeId1: null,
            equipeId2: null,
            libelle1: '2e Poule B',
            libelle2: '1er Poule A',
          }),
        ],
      }),
      engine,
    );
    const lignes = res[0].equipes;
    expect(lignes.map((l) => [l.rang, l.nom, l.enAttente])).toEqual([
      [1, 'Lions', false],
      [2, '1er Poule A', true],
      [3, '2e Poule B', true],
    ]);
    expect(lignes[1]).toMatchObject({
      equipeId: null,
      logoUrl: null,
      joues: 0,
      points: 0,
    });
    expect(res[0].complet).toBe(false);
  });

  it("n'utilise que les matchs dont le score est retenu et les deux côtés résolus", () => {
    const res = construireClassementsGroupes(
      entree({
        matchs: [
          match({ numMatch: 1, score: { scoreA: 2, scoreB: 0 } }),
          match({ numMatch: 2, score: null }),
        ],
      }),
      engine,
    );
    expect(res[0].complet).toBe(false);
    expect(res[0].equipes.find((l) => l.equipeId === 1)?.joues).toBe(1);
  });

  it("repli sur le libellé TA_MATCHS quand ta_equipes ne connaît pas l'équipe", () => {
    const res = construireClassementsGroupes(
      entree({
        nomParEquipeId: new Map(),
        matchs: [
          match({
            equipeId1: 7,
            equipeId2: 8,
            libelle1: ' Aigles ',
            libelle2: 'Loups',
          }),
        ],
      }),
      engine,
    );
    expect(res[0].equipes.map((l) => l.nom).sort()).toEqual([
      'Aigles',
      'Loups',
    ]);
  });

  it('transmet les règles de départage au moteur', () => {
    const compute = jest.fn().mockReturnValue([]);
    construireClassementsGroupes(
      entree({ reglesTieBreak: ['DIFF', 'BP'], matchs: [match({})] }),
      { compute },
    );
    expect(compute).toHaveBeenCalledWith([1, 2], [], ['DIFF', 'BP']);
  });
});
