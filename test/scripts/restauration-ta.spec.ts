// Retour arrière d'une bascule de saison (critère 4, B14) : fonctions de
// scripts/lib/restauration-ta.ts, sans base réelle.
import { gzipSync } from 'zlib';
import {
  comptesActuels,
  confirmationsPosterieures,
  ecartsComptes,
  lireDump,
  lireDumpDeBascule,
  ORDRE_SUPPRESSION,
  parserArgsRestauration,
  restaurer,
  resumeDump,
  reviverLigne,
} from '../../scripts/lib/restauration-ta';
import {
  envelopper,
  serialiserDump,
} from '../../src/planning/domain/saison/dump-ta';

function enveloppe() {
  return envelopper({
    editionId: 2,
    editionSortanteId: 1,
    maintenant: new Date('2026-11-22T10:00:00Z'),
    payload: {
      TA_MATCHS: [
        {
          numMatch: 1,
          dateHeure: new Date('2026-05-23T08:00:00Z'),
          equipeId1: 1,
        },
      ],
      ta_equipes: [
        { id: 1, equipe: 'Rouen', equipeRefId: 10 },
        { id: 2, equipe: 'Orphelin', equipeRefId: 99 },
      ],
      ta_classement: [],
      ta_joueurs: [{ id: 1, nom: 'Martin', inconnu: 'x' }],
      ta_configuration: [{ id: 1 }],
    },
    complements: {
      planning_match_slots: [{ id: 5, editionId: 1, numMatch: 1 }],
      match_live: [],
      match_but: [],
      match_penalite: [],
      match_preparation: [],
      match_evenements: [],
    },
  });
}
const json = () => Buffer.from(serialiserDump(enveloppe()), 'utf8');

describe('lireDump', () => {
  it('lit un dump JSON ou gzip (même résultat)', () => {
    const a = lireDump(json());
    const b = lireDump(gzipSync(json()));
    expect(b).toEqual(a);
    expect(a).toMatchObject({
      exporteLe: '2026-11-22T10:00:00.000Z',
      editionId: 2,
      editionSortanteId: 1,
    });
    expect(a.compteurs).toMatchObject({
      TA_MATCHS: 1,
      ta_equipes: 2,
      planning_match_slots: 1,
      match_live: 0,
    });
    expect(Object.keys(a.tables)).toHaveLength(11);
  });

  it('accepte un export brut GET /export-ta (5 tables, sans compléments ni date)', () => {
    const brut = Buffer.from(JSON.stringify(enveloppe().payload));
    const d = lireDump(brut);
    expect(d.exporteLe).toBeNull();
    expect(Object.keys(d.tables).sort()).toEqual([
      'TA_MATCHS',
      'ta_classement',
      'ta_configuration',
      'ta_equipes',
      'ta_joueurs',
    ]);
  });

  it.each([
    ['JSON invalide', Buffer.from('{oops'), 'JSON invalide'],
    ['non objet', Buffer.from('42'), 'objet attendu'],
    [
      'version inconnue',
      Buffer.from('{"formatVersion":2}'),
      'Version de dump inconnue',
    ],
    ['sans payload', Buffer.from('{"formatVersion":1}'), 'payload absent'],
    [
      'table TA_* absente',
      Buffer.from('{"TA_MATCHS":[]}'),
      'Table ta_equipes absente',
    ],
  ])('refuse : %s', (_l, contenu, message) => {
    expect(() => lireDump(contenu)).toThrow(message);
  });

  it('refuse un compteur incohérent et un complément absent d’une enveloppe', () => {
    const env = JSON.parse(serialiserDump(enveloppe()));
    env.compteurs.ta_equipes = 5;
    expect(() => lireDump(Buffer.from(JSON.stringify(env)))).toThrow(
      'compteur 5',
    );
    const env2 = JSON.parse(serialiserDump(enveloppe()));
    delete env2.complements.match_live;
    expect(() => lireDump(Buffer.from(JSON.stringify(env2)))).toThrow(
      'Table match_live absente',
    );
  });
});

describe('reviverLigne', () => {
  const champs = new Map<string, 'DateTime' | 'Bytes' | 'autre'>([
    ['id', 'autre'],
    ['dateHeure', 'DateTime'],
    ['logo', 'Bytes'],
    ['brut', 'Bytes'],
    ['nul', 'DateTime'],
  ]);

  it('ISO → Date, $buffer / Buffer JSON → Buffer, null conservé, champs inconnus retirés', () => {
    const l = reviverLigne(
      {
        id: 1,
        dateHeure: '2026-05-23T08:00:00.000Z',
        logo: { $buffer: Buffer.from('png').toString('base64') },
        brut: { type: 'Buffer', data: [1, 2] },
        nul: null,
        horsModele: 'x',
      },
      champs,
    );
    expect(l.dateHeure).toEqual(new Date('2026-05-23T08:00:00.000Z'));
    expect((l.logo as Buffer).toString()).toBe('png');
    expect([...(l.brut as Buffer)]).toEqual([1, 2]);
    expect(l.nul).toBeNull();
    expect(l).not.toHaveProperty('horsModele');
  });

  it('date invalide → erreur explicite', () => {
    expect(() => reviverLigne({ dateHeure: 'pas une date' }, champs)).toThrow(
      'Date invalide pour dateHeure',
    );
  });
});

describe('ecartsComptes, resumeDump, parserArgsRestauration', () => {
  it('ecartsComptes liste les tables différentes', () => {
    expect(
      ecartsComptes(
        { TA_MATCHS: 2, ta_equipes: 1 },
        { TA_MATCHS: 2, ta_equipes: 1 },
      ),
    ).toEqual([]);
    expect(ecartsComptes({ TA_MATCHS: 2 }, { TA_MATCHS: 1 })).toEqual([
      'TA_MATCHS : 1 ligne(s) relue(s), 2 attendue(s)',
    ]);
  });

  it('resumeDump affiche date, éditions et comptes', () => {
    const r = resumeDump(lireDump(json()));
    expect(r).toContain('2026-11-22T10:00:00.000Z');
    expect(r).toContain('entrante 2, sortante 1');
    expect(r).toMatch(/ta_equipes\s+2 ligne/);
  });

  it('parserArgsRestauration sépare ses options de celles du garde-fou', () => {
    expect(
      parserArgsRestauration([
        '--target=rchcu11_tournoi_test',
        '--bascule=3',
        '--forcer',
        '--dry-run',
      ]),
    ).toEqual({
      restauration: { fichier: null, basculeId: 3, forcer: true },
      reste: ['--target=rchcu11_tournoi_test', '--dry-run'],
    });
    expect(
      parserArgsRestauration(['--fichier=out/d.json']).restauration.fichier,
    ).toBe('out/d.json');
  });

  it('parserArgsRestauration exige une source et un id valide', () => {
    expect(() => parserArgsRestauration(['--target=x'])).toThrow(
      'Source obligatoire',
    );
    expect(() => parserArgsRestauration(['--bascule=abc'])).toThrow(
      '--bascule invalide',
    );
    expect(() => parserArgsRestauration(['--bascule=0'])).toThrow(
      '--bascule invalide',
    );
  });
});

/** Client Prisma simulé : tables en mémoire, transaction = même client. */
function makePrisma(initial: Partial<Record<string, unknown[]>> = {}) {
  const tables: Record<string, unknown[]> = {};
  const delegues: Record<string, unknown> = {};
  for (const d of [
    'taMatch',
    'taEquipe',
    'taClassement',
    'taJoueur',
    'taConfiguration',
    'planningMatchSlot',
    'matchLive',
    'matchBut',
    'matchPenalite',
    'matchPreparation',
    'matchEvenement',
  ]) {
    tables[d] = [...(initial[d] ?? [{ ancien: true }])];
    delegues[d] = {
      count: jest.fn(async () => tables[d].length),
      deleteMany: jest.fn(async () => {
        const count = tables[d].length;
        tables[d] = [];
        return { count };
      }),
      createMany: jest.fn(async ({ data }: { data: unknown[] }) => {
        tables[d].push(...data);
        return { count: data.length };
      }),
      findMany: jest.fn(async () => tables[d]),
    };
  }
  const tx = {
    ...delegues,
    taCacheSnapshot: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
    planningBasculeSaison: { update: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    ...tx,
    inscEquipeReferentiel: {
      findMany: jest.fn().mockResolvedValue([{ id: 10 }]),
    },
    planningConfirmation: { count: jest.fn().mockResolvedValue(0) },
    planningBasculeSaison: {
      ...tx.planningBasculeSaison,
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
  };
  return { prisma, tx, tables };
}

describe('restaurer', () => {
  it('critère 4 : vide puis réinsère les 10 tables, relit les comptes, marque la bascule ABANDONNEE', async () => {
    const { prisma, tx, tables } = makePrisma();
    const dump = lireDump(json());
    const rapport = await restaurer(prisma as any, dump, { basculeId: 7 });

    expect(rapport.supprimees.TA_MATCHS).toBe(1);
    expect(rapport.relues).toEqual(dump.compteurs);
    expect(tables.taEquipe).toHaveLength(2);
    // DateTime relue en Date, champ inconnu du modèle retiré.
    expect(
      (tables.taMatch[0] as { dateHeure: unknown }).dateHeure,
    ).toBeInstanceOf(Date);
    expect(tables.taJoueur[0]).not.toHaveProperty('inconnu');
    // EQUIPE_REF_ID orphelin (99 absent du référentiel) remis à NULL.
    expect(rapport.equipeRefIdsRetires).toBe(1);
    expect(
      (tables.taEquipe as { equipeRefId: unknown }[]).map((e) => e.equipeRefId),
    ).toEqual([10, null]);
    expect(tx.taCacheSnapshot.deleteMany).toHaveBeenCalledWith({});
    expect(tx.planningBasculeSaison.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { statut: 'ABANDONNEE', abandonneeAt: expect.any(Date) },
    });
  });

  it('ordre : enfants supprimés avant les parents, insertion en sens inverse', async () => {
    const { prisma, tx } = makePrisma();
    await restaurer(prisma as any, lireDump(json()));
    const t = tx as unknown as Record<
      string,
      { deleteMany: jest.Mock; createMany: jest.Mock }
    >;
    const ordreDel = (d: string) => t[d].deleteMany.mock.invocationCallOrder[0];
    expect(ordreDel('matchBut')).toBeLessThan(ordreDel('matchLive'));
    expect(ordreDel('taMatch')).toBeLessThan(ordreDel('taEquipe'));
    // createMany n'est appelé que pour les tables non vides : ta_configuration avant TA_MATCHS.
    expect(
      t.taConfiguration.createMany.mock.invocationCallOrder[0],
    ).toBeLessThan(t.taMatch.createMany.mock.invocationCallOrder[0]);
    expect(t.matchLive.createMany).not.toHaveBeenCalled();
    expect(tx.planningBasculeSaison.update).not.toHaveBeenCalled();
    expect(ORDRE_SUPPRESSION).toHaveLength(11);
  });

  it('export brut : ne touche que les 5 tables TA_*', async () => {
    const { prisma, tables } = makePrisma();
    await restaurer(
      prisma as any,
      lireDump(Buffer.from(JSON.stringify(enveloppe().payload))),
    );
    expect(tables.planningMatchSlot).toEqual([{ ancien: true }]);
    expect(tables.matchLive).toEqual([{ ancien: true }]);
  });

  it('dump antérieur au journal (sans match_evenements) : restaurable, journal actuel intact', async () => {
    const env = JSON.parse(serialiserDump(enveloppe()));
    delete env.complements.match_evenements;
    delete env.compteurs.match_evenements;
    const { prisma, tables } = makePrisma();
    await restaurer(prisma as any, lireDump(Buffer.from(JSON.stringify(env))));
    expect(tables.taEquipe).toHaveLength(2);
    expect(tables.matchEvenement).toEqual([{ ancien: true }]);
  });

  it('journal restauré : ids conservés, un envoi en attente n’est pas renvoyé au webhook', async () => {
    const env = JSON.parse(serialiserDump(enveloppe()));
    const ligne = {
      numMatch: 1,
      type: 'MATCH_ANNONCE',
      survenuAt: '2026-05-23T08:00:00.000Z',
      actionJson: null,
      envoiProchaineAt: '2026-05-23T08:00:05.000Z',
    };
    env.complements.match_evenements = [
      { ...ligne, id: 41, envoiStatut: 'EN_ATTENTE' },
      { ...ligne, id: 42, envoiStatut: 'ENVOYE', envoiProchaineAt: null },
      { ...ligne, id: 43, envoiStatut: null, envoiProchaineAt: null },
    ];
    env.compteurs.match_evenements = 3;
    const { prisma, tables } = makePrisma();
    await restaurer(prisma as any, lireDump(Buffer.from(JSON.stringify(env))));

    expect(tables.matchEvenement).toMatchObject([
      { id: 41, envoiStatut: 'ECHEC', envoiProchaineAt: null },
      { id: 42, envoiStatut: 'ENVOYE' },
      { id: 43, envoiStatut: null },
    ]);
    expect(
      (tables.matchEvenement[0] as { survenuAt: unknown }).survenuAt,
    ).toEqual(new Date('2026-05-23T08:00:00.000Z'));
  });

  it('écart de comptes après insertion → erreur (transaction annulée)', async () => {
    const { prisma, tx } = makePrisma();
    (tx as any).taJoueur.count = jest.fn().mockResolvedValue(0);
    await expect(restaurer(prisma as any, lireDump(json()))).rejects.toThrow(
      /Restauration annulée[\s\S]*ta_joueurs/,
    );
    expect(tx.taCacheSnapshot.deleteMany).not.toHaveBeenCalled();
  });

  it('comptesActuels et confirmationsPosterieures', async () => {
    const { prisma } = makePrisma();
    expect(
      await comptesActuels(prisma as any, ['TA_MATCHS', 'ta_equipes']),
    ).toEqual({ TA_MATCHS: 1, ta_equipes: 1 });

    prisma.planningConfirmation.count.mockResolvedValue(1);
    expect(
      await confirmationsPosterieures(prisma as any, lireDump(json())),
    ).toBe(1);
    expect(prisma.planningConfirmation.count).toHaveBeenCalledWith({
      where: { confirmedAt: { gt: new Date('2026-11-22T10:00:00.000Z') } },
    });
    // Export brut sans date : pas de contrôle possible.
    expect(
      await confirmationsPosterieures(
        prisma as any,
        lireDump(Buffer.from(JSON.stringify(enveloppe().payload))),
      ),
    ).toBe(0);
  });

  it('lireDumpDeBascule : blob de la bascule, erreurs explicites', async () => {
    const { prisma } = makePrisma();
    prisma.planningBasculeSaison.findUnique.mockResolvedValueOnce(null);
    await expect(lireDumpDeBascule(prisma as any, 7)).rejects.toThrow(
      'Bascule 7 introuvable',
    );
    prisma.planningBasculeSaison.findUnique.mockResolvedValueOnce({
      id: 7,
      dump: null,
    });
    await expect(lireDumpDeBascule(prisma as any, 7)).rejects.toThrow(
      'pas de dump stocké',
    );
    prisma.planningBasculeSaison.findUnique.mockResolvedValueOnce({
      id: 7,
      dump: { contenu: new Uint8Array([1]) },
    });
    expect(Buffer.isBuffer(await lireDumpDeBascule(prisma as any, 7))).toBe(
      true,
    );
  });
});
