import { cleNom, EQUIPE_NOM_MAX, planifierSynchro } from './synchro-equipes';

const slug = (nom: string) => nom.toLowerCase().replace(/[^a-z0-9]+/g, '-');

describe('cleNom', () => {
  it('ignore casse, accents et espaces multiples', () => {
    expect(cleNom('  Hockey  Club   Évry ')).toBe('hockey club evry');
    expect(cleNom('RCHC')).toBe(cleNom('rchc'));
  });
});

describe('planifierSynchro (B8)', () => {
  it('relie par EQUIPE_REF_ID, sinon par nom (ligne non liée), sinon crée avec ID = max + 1', () => {
    const plan = planifierSynchro(
      [
        { cle: 'ref:10', equipeRefId: 10, nom: 'Rouen' },
        { cle: 'ref:11', equipeRefId: 11, nom: 'Amiens' },
        { cle: 'ref:12', equipeRefId: 12, nom: 'Caen' },
      ],
      [
        { id: 5, equipe: 'Rouen 2026', equipeRefId: 10 },
        { id: 7, equipe: 'AMIENS', equipeRefId: null },
        { id: 9, equipe: 'Dijon', equipeRefId: null },
      ],
      new Set(),
      slug,
    );
    expect(plan.mettreAJour).toEqual([
      {
        id: 5,
        equipe: 'Rouen',
        equipeRefId: 10,
        cle: 'ref:10',
        lieeParNom: false,
      },
      {
        id: 7,
        equipe: 'Amiens',
        equipeRefId: 11,
        cle: 'ref:11',
        lieeParNom: true,
      },
    ]);
    expect(plan.creer).toEqual([
      { id: 10, equipe: 'Caen', image: 'caen', equipeRefId: 12, cle: 'ref:12' },
    ]);
    expect(plan.supprimer).toEqual([9]);
    expect([...plan.taIdParCle]).toEqual([
      ['ref:10', 5],
      ['ref:11', 7],
      ['ref:12', 10],
    ]);
  });

  it('ne reprend jamais par nom une ligne liée à une autre équipe du référentiel', () => {
    const plan = planifierSynchro(
      [{ cle: 'ref:2', equipeRefId: 2, nom: 'Lyon' }],
      [{ id: 1, equipe: 'Lyon', equipeRefId: 99 }],
      new Set(),
      slug,
    );
    expect(plan.creer.map((c) => c.id)).toEqual([2]);
    expect(plan.supprimer).toEqual([1]);
  });

  it('équipe libre : reprise par nom, sinon création sans EQUIPE_REF_ID', () => {
    const plan = planifierSynchro(
      [
        { cle: 'libre:40', equipeRefId: null, nom: 'Invités' },
        { cle: 'libre:41', equipeRefId: null, nom: 'Sélection Nord' },
      ],
      [{ id: 3, equipe: 'invités', equipeRefId: null }],
      new Set(),
      slug,
    );
    expect(plan.mettreAJour).toEqual([
      {
        id: 3,
        equipe: 'Invités',
        equipeRefId: null,
        cle: 'libre:40',
        lieeParNom: false,
      },
    ]);
    expect(plan.creer).toEqual([
      {
        id: 4,
        equipe: 'Sélection Nord',
        image: 's-lection-nord',
        equipeRefId: null,
        cle: 'libre:41',
      },
    ]);
  });

  it('le référentiel a priorité sur une équipe libre de même nom', () => {
    const plan = planifierSynchro(
      [
        { cle: 'libre:1', equipeRefId: null, nom: 'Rouen' },
        { cle: 'ref:8', equipeRefId: 8, nom: 'Rouen' },
      ],
      [{ id: 2, equipe: 'Rouen', equipeRefId: null }],
      new Set(),
      slug,
    );
    expect(plan.taIdParCle.get('ref:8')).toBe(2);
    expect(plan.taIdParCle.get('libre:1')).toBe(3);
  });

  it('doublon de liaison : la ligne la plus récente gagne, l’autre est supprimée', () => {
    const plan = planifierSynchro(
      [{ cle: 'ref:4', equipeRefId: 4, nom: 'Metz' }],
      [
        { id: 1, equipe: 'Metz', equipeRefId: 4 },
        { id: 6, equipe: 'Metz bis', equipeRefId: 4 },
      ],
      new Set(),
      slug,
    );
    expect(plan.taIdParCle.get('ref:4')).toBe(6);
    expect(plan.supprimer).toEqual([1]);
  });

  it('garde les lignes non placées encore référencées par TA_MATCHS', () => {
    const plan = planifierSynchro(
      [],
      [
        { id: 1, equipe: 'A', equipeRefId: null },
        { id: 2, equipe: 'B', equipeRefId: 3 },
      ],
      new Set([2]),
      slug,
    );
    expect(plan.supprimer).toEqual([1]);
  });

  it('tronque le nom à 50 caractères', () => {
    const long = 'X'.repeat(80);
    const plan = planifierSynchro(
      [{ cle: 'ref:1', equipeRefId: 1, nom: long }],
      [],
      new Set(),
      slug,
    );
    expect(plan.creer[0].equipe).toHaveLength(EQUIPE_NOM_MAX);
    expect(plan.creer[0].id).toBe(1);
  });

  it('critère 3 : 12 équipes 2027 sur une base 2026 → 12 lignes ciblées, les 2026 absentes supprimées', () => {
    const equipes2027 = Array.from({ length: 12 }, (_, i) => ({
      cle: `ref:${100 + i}`,
      equipeRefId: 100 + i,
      nom: `Équipe ${i + 1}`,
    }));
    const existantes2026 = Array.from({ length: 16 }, (_, i) => ({
      id: i + 1,
      equipe: i < 6 ? `Équipe ${i + 1}` : `Club 2026 ${i}`,
      equipeRefId: null,
    }));
    const plan = planifierSynchro(equipes2027, existantes2026, new Set(), slug);
    expect(plan.taIdParCle.size).toBe(12);
    expect(plan.mettreAJour).toHaveLength(6);
    expect(plan.mettreAJour.every((m) => m.lieeParNom)).toBe(true);
    expect(plan.creer.map((c) => c.id)).toEqual([17, 18, 19, 20, 21, 22]);
    expect(plan.supprimer).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
  });
});
