import { construireFil, NB_SUIVANTES, type EtatPassage } from './fil-equipes';

const cr = (equipeId: number, debut: string, nom = `E${equipeId}`) => ({
  equipeId,
  equipeNom: nom,
  debut,
  fin: debut.replace(':00.000', ':20.000'),
});
const fini = (d = '2027-05-22T09:00:00.000Z'): EtatPassage => ({
  appeleeA: null,
  termineeA: new Date(d),
});

describe('construireFil (fil des équipes, spec §1.1)', () => {
  const creneaux = [
    cr(3, '2027-05-22T10:00:00.000Z'),
    cr(1, '2027-05-22T08:00:00.000Z'),
    cr(2, '2027-05-22T09:00:00.000Z'),
    cr(1, '2027-05-22T11:00:00.000Z'), // 2e créneau de la même équipe : ignoré
    cr(4, '2027-05-22T12:00:00.000Z'),
  ];

  it('ordre des créneaux, une fois par équipe ; première équipe en cours', () => {
    const fil = construireFil({
      creneaux,
      equipesRepli: [],
      passages: new Map(),
    });
    expect(fil.source).toBe('CRENEAUX');
    expect(fil.toutes.map((c) => c.taEquipeId)).toEqual([1, 2, 3, 4]);
    expect(fil.toutes[0]).toMatchObject({
      statut: 'EN_COURS',
      debut: '2027-05-22T08:00:00.000Z',
      nom: 'E1',
    });
    expect(fil.precedente).toBeNull();
    expect(fil.enCours?.taEquipeId).toBe(1);
    expect(fil.suivantes.map((c) => c.taEquipeId)).toEqual([2, 3]);
    expect(fil.suivantes).toHaveLength(NB_SUIVANTES);
  });

  it('terminer une équipe fait passer la suivante en cours ; la précédente est la dernière terminée', () => {
    const passages = new Map<number, EtatPassage>([
      [1, fini()],
      [3, { appeleeA: new Date('2027-05-22T09:50:00.000Z'), termineeA: null }],
    ]);
    const fil = construireFil({ creneaux, equipesRepli: [], passages });
    expect(fil.precedente).toMatchObject({
      taEquipeId: 1,
      statut: 'TERMINEE',
      termineeA: '2027-05-22T09:00:00.000Z',
    });
    expect(fil.enCours?.taEquipeId).toBe(2);
    expect(fil.suivantes.map((c) => [c.taEquipeId, c.statut])).toEqual([
      [3, 'APPELEE'],
      [4, 'A_VENIR'],
    ]);
    expect(fil.toutes[2].appeleeA).toBe('2027-05-22T09:50:00.000Z');
  });

  it('une équipe terminée hors ordre n’apparaît pas dans les suivantes', () => {
    const fil = construireFil({
      creneaux,
      equipesRepli: [],
      passages: new Map([[3, fini()]]),
    });
    expect(fil.enCours?.taEquipeId).toBe(1);
    expect(fil.suivantes.map((c) => c.taEquipeId)).toEqual([2, 4]);
  });

  it('toutes terminées : ni en cours ni suivantes, précédente = la dernière', () => {
    const passages = new Map([1, 2, 3, 4].map((id) => [id, fini()] as const));
    const fil = construireFil({ creneaux, equipesRepli: [], passages });
    expect(fil.enCours).toBeNull();
    expect(fil.suivantes).toEqual([]);
    expect(fil.precedente?.taEquipeId).toBe(4);
  });

  it('sans créneau : repli sur l’ordre des équipes (heure de challenge legacy)', () => {
    const fil = construireFil({
      creneaux: [],
      equipesRepli: [
        {
          taEquipeId: 10,
          nom: 'Rennes',
          challengeA: '2027-05-22T08:00:00.000Z',
          nbGardiens: 1,
        },
        { taEquipeId: 11, nom: 'Brest', challengeA: null, nbGardiens: 0 },
      ],
      passages: new Map(),
    });
    expect(fil.source).toBe('ORDRE_EQUIPES');
    expect(fil.toutes).toEqual([
      {
        taEquipeId: 10,
        nom: 'Rennes',
        debut: '2027-05-22T08:00:00.000Z',
        fin: null,
        statut: 'EN_COURS',
        appeleeA: null,
        termineeA: null,
      },
      {
        taEquipeId: 11,
        nom: 'Brest',
        debut: null,
        fin: null,
        statut: 'A_VENIR',
        appeleeA: null,
        termineeA: null,
      },
    ]);
  });

  it('aucune équipe : fil vide', () => {
    expect(
      construireFil({ creneaux: [], equipesRepli: [], passages: new Map() }),
    ).toEqual({
      source: 'ORDRE_EQUIPES',
      precedente: null,
      enCours: null,
      suivantes: [],
      toutes: [],
    });
  });
});
