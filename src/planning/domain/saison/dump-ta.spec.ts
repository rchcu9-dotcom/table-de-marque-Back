import {
  DumpInvalideError,
  envelopper,
  serialiserDump,
  tablesModifiees,
  TABLES_COMPLEMENTS,
  TABLES_TA,
  verifierEnveloppe,
} from './dump-ta';

const payload = () => ({
  TA_MATCHS: [{ numMatch: 1 }, { numMatch: 2 }],
  ta_equipes: [{ id: 1 }],
  ta_classement: [],
  ta_joueurs: [{ id: 9 }],
  ta_configuration: [{ id: 1 }],
});
const complements = () => ({
  planning_match_slots: [{ id: 1 }],
  match_live: [],
  match_but: [],
  match_penalite: [],
  match_preparation: [],
  match_evenements: [],
});

describe('dump-ta (B6, B7)', () => {
  it('envelopper : version, date ISO et compteurs égaux aux longueurs', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: 1,
      maintenant: new Date('2026-11-22T10:00:00Z'),
      payload: payload(),
      complements: complements(),
    });
    expect(env.formatVersion).toBe(1);
    expect(env.exporteLe).toBe('2026-11-22T10:00:00.000Z');
    expect(env.compteurs).toEqual({
      TA_MATCHS: 2,
      ta_equipes: 1,
      ta_classement: 0,
      ta_joueurs: 1,
      ta_configuration: 1,
      planning_match_slots: 1,
      match_live: 0,
      match_but: 0,
      match_penalite: 0,
      match_preparation: 0,
      match_evenements: 0,
    });
    expect(() => verifierEnveloppe(env)).not.toThrow();
  });

  it('critère 2 : le dump relu contient les 5 tables TA_*', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: null,
      maintenant: new Date(),
      payload: payload(),
      complements: complements(),
    });
    const relu: unknown = JSON.parse(serialiserDump(env));
    verifierEnveloppe(relu);
    expect(Object.keys(relu.payload).sort()).toEqual([...TABLES_TA].sort());
    expect(Object.keys(relu.complements).sort()).toEqual(
      [...TABLES_COMPLEMENTS].sort(),
    );
  });

  it.each([
    ['non objet', null, 'objet attendu'],
    ['version inconnue', { formatVersion: 2 }, 'Version de dump inconnue'],
    ['incomplet', { formatVersion: 1, payload: {} }, 'Dump incomplet'],
  ])('verifierEnveloppe refuse un dump %s', (_l, valeur, message) => {
    expect(() => verifierEnveloppe(valeur)).toThrow(message);
  });

  it('verifierEnveloppe refuse une table absente ou un compteur faux', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: null,
      maintenant: new Date(),
      payload: payload(),
      complements: complements(),
    });
    const sansTable = JSON.parse(serialiserDump(env)) as Record<string, any>;
    delete sansTable.payload.ta_joueurs;
    expect(() => verifierEnveloppe(sansTable)).toThrow(
      'Table ta_joueurs absente du dump',
    );

    const compteurFaux = JSON.parse(serialiserDump(env)) as Record<string, any>;
    compteurFaux.compteurs.TA_MATCHS = 3;
    expect(() => verifierEnveloppe(compteurFaux)).toThrow(DumpInvalideError);

    const complementFaux = JSON.parse(serialiserDump(env)) as Record<
      string,
      any
    >;
    complementFaux.compteurs.planning_match_slots = 0;
    expect(() => verifierEnveloppe(complementFaux)).toThrow(
      'planning_match_slots',
    );
  });

  it('un dump sans le journal des événements ne permet pas la purge (ADR-009)', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: null,
      maintenant: new Date(),
      payload: payload(),
      complements: complements(),
    });
    delete (env.complements as Record<string, unknown>).match_evenements;
    expect(() => verifierEnveloppe(env)).toThrow(
      'Table match_evenements absente du dump',
    );
  });

  it('tablesModifiees liste les tables dont le compte a changé', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: null,
      maintenant: new Date(),
      payload: payload(),
      complements: complements(),
    });
    expect(tablesModifiees(env.compteurs, { ...env.compteurs })).toEqual([]);
    expect(
      tablesModifiees(env.compteurs, {
        ...env.compteurs,
        TA_MATCHS: 3,
        match_live: 1,
      }),
    ).toEqual(['TA_MATCHS', 'match_live']);
  });

  it('serialiserDump : BigInt → nombre, Buffer → base64', () => {
    const env = envelopper({
      editionId: 2,
      editionSortanteId: null,
      maintenant: new Date(),
      payload: {
        ...payload(),
        ta_configuration: [{ n: BigInt(7), b: Buffer.from('abc') }],
      },
      complements: complements(),
    });
    const relu = JSON.parse(serialiserDump(env)) as {
      payload: { ta_configuration: unknown[] };
    };
    expect(relu.payload.ta_configuration[0]).toEqual({
      n: 7,
      b: { $buffer: Buffer.from('abc').toString('base64') },
    });
  });
});
