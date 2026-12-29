import type { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import type { PrismaTournoiPublicReader } from '@/planning/infrastructure/persistence/prisma-tournoi-public.reader';
import { PrismaButsReader } from './prisma-buts.reader';
import { PrismaContexteAppelReader } from './prisma-contexte-appel.reader';
import { PrismaRepasReader } from './prisma-repas.reader';

const MIDI = new Date('2027-05-22T12:00:00+02:00');
const QUINZE_AVANT = new Date('2027-05-22T11:45:00+02:00');

function creneau(id: number, p: object = {}) {
  return {
    id,
    activiteId: 1,
    date: new Date('2027-05-22'),
    heureDebut: MIDI,
    dureeMin: 45,
    equipeId: 11,
    equipeLabel: null,
    ...p,
  };
}

/** Vraie construction du planning public (construireCreneauxPublics), sur des lignes simulées. */
function monter(creneaux: object[], p: object = {}) {
  const activites = new Map([
    [1, 'REPAS du midi'],
    [2, 'Challenge'],
  ]);
  const donnees = {
    jours: [
      {
        id: 1,
        numeroJour: 1,
        date: new Date('2027-05-22'),
        heureDebut: MIDI,
        heureFin: MIDI,
        typeJournee: '5V5',
      },
    ],
    creneaux,
    activites,
    nomParEquipeId: new Map([[11, 'Rennes']]),
    resolutionParLibelle: new Map([
      ['1er poule a', { equipeId: 10, nom: 'Brest' }],
    ]),
    legacy: null,
    ...p,
  };
  const lireCreneaux = jest.fn().mockResolvedValue(donnees);
  const findMany = jest.fn().mockResolvedValue(
    creneaux.map((c) => ({
      activite: {
        label: activites.get((c as { activiteId: number }).activiteId),
      },
    })),
  );
  const prisma = {
    creneauActivite: { findMany },
  } as unknown as PrismaService;
  const reader = new PrismaRepasReader(prisma, {
    lireCreneaux,
  } as unknown as PrismaTournoiPublicReader);
  const contextes = new PrismaContexteAppelReader(
    prisma,
    reader,
    new PrismaButsReader(prisma),
  );
  return { reader, contextes, lireCreneaux, findMany, donnees };
}

describe('repasDus', () => {
  it('repas des équipes connues, y compris une place résolue ; ni place en attente ni challenge', async () => {
    const { reader, findMany } = monter([
      creneau(1),
      creneau(2, { equipeId: null, equipeLabel: '1er Poule A' }),
      creneau(3, { equipeId: null, equipeLabel: '2e Poule A' }),
      creneau(4, { activiteId: 2 }),
      creneau(5, { heureDebut: new Date('2027-05-22T12:30:00+02:00') }),
    ]);
    await expect(reader.repasDus(3, QUINZE_AVANT)).resolves.toEqual([
      { creneauId: 1, taEquipeId: 11, equipeNom: 'Rennes', debut: MIDI },
      { creneauId: 2, taEquipeId: 10, equipeNom: 'Brest', debut: MIDI },
    ]);
    expect(findMany.mock.calls[0][0].where).toEqual({
      editionId: 3,
      heureDebut: {
        gt: new Date('2027-05-22T11:50:00+02:00'),
        lte: MIDI,
      },
    });
  });

  it.each([
    ['aucun créneau proche', []],
    ['seulement un challenge (critère 7)', [creneau(4, { activiteId: 2 })]],
  ])('%s : le planning n’est pas lu', async (_cas, creneaux) => {
    const { reader, lireCreneaux } = monter(creneaux);
    await expect(reader.repasDus(3, QUINZE_AVANT)).resolves.toEqual([]);
    expect(lireCreneaux).not.toHaveBeenCalled();
  });

  it('repas de 2026 : jamais annoncés', async () => {
    const { reader } = monter([creneau(1)], {
      legacy: { matchs: [], equipes: [] },
    });
    await expect(reader.repasDus(3, QUINZE_AVANT)).resolves.toEqual([]);
  });

  it('lectures simultanées partagées, sans rien garder ensuite, même après une panne', async () => {
    const { reader, lireCreneaux } = monter([creneau(1), creneau(6)]);
    await Promise.all([reader.lireRepas(3, 1), reader.lireRepas(3, 6)]);
    expect(lireCreneaux).toHaveBeenCalledTimes(1);
    lireCreneaux.mockRejectedValueOnce(new Error('panne'));
    await expect(reader.lireRepas(3, 1)).rejects.toThrow('panne');
    await expect(reader.lireRepas(3, 1)).resolves.toMatchObject({
      creneauId: 1,
    });
    expect(lireCreneaux).toHaveBeenCalledTimes(3);
  });
});

describe('contexte d’un repas, relu juste avant l’envoi', () => {
  const ENVOI = {
    type: 'REPAS' as const,
    activite: 1,
    taEquipeId: 11,
    editionId: 3,
    appelAt: QUINZE_AVANT,
  };

  it('nom de l’équipe et heure de Paris', async () => {
    await expect(monter([creneau(1)]).contextes.lire(ENVOI)).resolves.toEqual({
      type: 'REPAS',
      activite: 1,
      taEquipeId: 11,
      editionId: 3,
      equipeNom: 'Rennes',
      heure: '12:00',
    });
  });

  it.each([
    ['supprimé', []],
    [
      'déplacé',
      [creneau(1, { heureDebut: new Date('2027-05-22T13:00:00+02:00') })],
    ],
    ['donné à une autre équipe', [creneau(1, { equipeId: 10 })]],
    ['devenu un challenge', [creneau(1, { activiteId: 2 })]],
    [
      'redevenu une place en attente',
      [creneau(1, { equipeId: null, equipeLabel: '2e Poule A' })],
    ],
  ])('null si le créneau est %s', async (_cas, creneaux) => {
    await expect(monter(creneaux).contextes.lire(ENVOI)).resolves.toBeNull();
  });
});
