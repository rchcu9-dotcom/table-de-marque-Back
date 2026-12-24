import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import {
  BasculeSaison,
  StatutBascule,
} from '../../../../domain/saison/bascule-saison.entity';
import {
  envelopper,
  serialiserDump,
  TableComplement,
  TableDump,
  TableTa,
} from '../../../../domain/saison/dump-ta';

/** Bascule de test : statut DUMP_OK, édition entrante 2, dump n° 30 par défaut. */
export function makeBascule(
  over: Partial<{ [K in keyof BasculeSaison]: BasculeSaison[K] }> & {
    statut?: StatutBascule;
  } = {},
): BasculeSaison {
  const b = {
    id: 7,
    editionId: 2,
    editionSortanteId: null,
    statut: 'DUMP_OK' as StatutBascule,
    utilisateurId: 1,
    auteurEmail: 'orga@example.test',
    dump: {
      id: 30,
      nomFichier: 'dump.json',
      tailleOctets: 120,
      sha256: 'a'.repeat(64),
    },
    volumesPurges: null,
    volumesEquipes: null,
    nbSlotsResolus: null,
    nbMatchsCrees: null,
    confirmationId: null,
    dumpAt: new Date('2026-11-22T10:00:00Z'),
    purgeAt: null,
    synchroAt: null,
    termineeAt: null,
    abandonneeAt: null,
    ...over,
  };
  return new BasculeSaison(
    b.id,
    b.editionId,
    b.editionSortanteId,
    b.statut,
    b.utilisateurId,
    b.auteurEmail,
    b.dump,
    b.volumesPurges,
    b.volumesEquipes,
    b.nbSlotsResolus,
    b.nbMatchsCrees,
    b.confirmationId,
    b.dumpAt,
    b.purgeAt,
    b.synchroAt,
    b.termineeAt,
    b.abandonneeAt,
  );
}

export function makeBasculeRepo() {
  return {
    enCours: jest.fn().mockResolvedValue(null),
    derniereTerminee: jest.fn().mockResolvedValue(null),
    trouver: jest.fn().mockResolvedValue(null),
    creerAvecDump: jest.fn(),
    remplacerDump: jest.fn(),
    lireDump: jest.fn().mockResolvedValue(null),
    avancer: jest.fn(),
    majChamps: jest.fn().mockResolvedValue(undefined),
    journal: jest.fn().mockResolvedValue([]),
  };
}

export const COMPTEURS_2026: Record<TableDump, number> = {
  TA_MATCHS: 2,
  ta_equipes: 1,
  ta_classement: 1,
  ta_joueurs: 1,
  ta_configuration: 1,
  planning_match_slots: 1,
  match_live: 0,
  match_but: 0,
  match_penalite: 0,
  match_preparation: 0,
  match_evenements: 0,
};

export function makeSaisonRepo() {
  return {
    statsMatchs: jest.fn().mockResolvedValue({
      total: 0,
      horsPlage: 0,
      premiere: null,
      derniere: null,
    }),
    compteurs: jest.fn().mockResolvedValue({ ...COMPTEURS_2026 }),
    lireComplements: jest.fn().mockResolvedValue(complements2026()),
    purger: jest.fn().mockResolvedValue({ TA_MATCHS: 2 }),
    listerEquipes: jest.fn().mockResolvedValue([]),
    idsEquipesReferencees: jest.fn().mockResolvedValue(new Set<number>()),
    listerJoueurs: jest.fn().mockResolvedValue([]),
    appliquerSynchro: jest.fn().mockResolvedValue(undefined),
  };
}

export function payload2026(): Record<TableTa, unknown[]> {
  return {
    TA_MATCHS: [
      { numMatch: 1, dateHeure: '2026-05-23T08:00:00.000Z' },
      { numMatch: 2, dateHeure: '2026-05-23T09:00:00.000Z' },
    ],
    ta_equipes: [{ id: 1, equipe: 'Rouen' }],
    ta_classement: [{ equipeId1: 1 }],
    ta_joueurs: [{ id: 1, nom: 'Martin' }],
    ta_configuration: [{ id: 1 }],
  };
}

export function complements2026(): Record<TableComplement, unknown[]> {
  return {
    planning_match_slots: [{ id: 1 }],
    match_live: [],
    match_but: [],
    match_penalite: [],
    match_preparation: [],
    match_evenements: [],
  };
}

/** Dump stocké tel que lu par BasculeSaisonRepository.lireDump (gzip + sha256 corrects). */
export function makeDumpStocke(
  transformer: (env: Record<string, any>) => Record<string, any> = (e) => e,
) {
  const env = envelopper({
    editionId: 2,
    editionSortanteId: null,
    maintenant: new Date('2026-11-22T10:00:00Z'),
    payload: payload2026(),
    complements: complements2026(),
  });
  const json = serialiserDump(env);
  const contenu = gzipSync(
    Buffer.from(JSON.stringify(transformer(JSON.parse(json))), 'utf8'),
  );
  return {
    contenu,
    sha256: createHash('sha256').update(contenu).digest('hex'),
    taille: contenu.length,
    nomFichier: 'dump-ta-2026-bascule.json',
  };
}

export function makeCaches() {
  return { invaliderTout: jest.fn().mockResolvedValue(undefined) };
}
