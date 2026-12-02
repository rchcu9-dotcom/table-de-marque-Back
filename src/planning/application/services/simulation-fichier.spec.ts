import {
  FORMAT_FICHIER_SIMULATION,
  ReferentielImport,
  lireFichierSimulation,
  versFichierSimulation,
} from './simulation-fichier';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import {
  makeActiviteGeneree,
  makeCreneauActivite,
  makeEquipesReelles,
  makeJour,
  makeMatchGenere,
  makeSimulationResult,
} from './__fixtures__/planning.fixtures';

const REPAS = 1;
const CHALLENGE = 2;

function referentiel(over: Partial<ReferentielImport> = {}): ReferentielImport {
  return {
    editionId: 1,
    equipes: makeEquipesReelles(2),
    jours: [makeJour({ numeroJour: 1 })],
    creneaux: [
      makeCreneauActivite({ id: 1, activiteId: REPAS }),
      makeCreneauActivite({
        id: 2,
        activiteId: CHALLENGE,
        heureDebut: new Date('2026-05-23T14:00:00.000Z'),
      }),
    ],
    libellesActivites: new Map([
      [REPAS, 'Repas'],
      [CHALLENGE, 'Challenge'],
    ]),
    ...over,
  };
}

function simulation() {
  return makeSimulationResult({
    matches: [
      makeMatchGenere({ numMatch: 1, patinoire: 1, groupeId: 12 }),
      makeMatchGenere({
        numMatch: 2,
        dateHeure: new Date('2026-05-23T16:00:00.000Z'),
        equipe1Ref: 'placeholder:groupe-12-rang-1',
        equipe1Nom: '1er Poule A',
      }),
    ],
    activites: [makeActiviteGeneree({ creneauId: 1, activiteId: REPAS })],
    surfacages: [
      new SurfacageGenere(
        3,
        1,
        1,
        new Date('2026-05-23T10:00:00.000Z'),
        20,
        'BLOC',
      ),
    ],
  });
}

/** Fichier tel qu'il voyage : sérialisé puis relu (dates en texte). */
function fichier(): Record<string, any> {
  return JSON.parse(JSON.stringify(versFichierSimulation(simulation())));
}

describe('versFichierSimulation', () => {
  it('produit un en-tête v1 et garde tout le planning', () => {
    const f = versFichierSimulation(
      simulation(),
      new Date('2026-12-01T00:00:00.000Z'),
    );
    expect(f).toMatchObject({
      format: FORMAT_FICHIER_SIMULATION,
      version: 1,
      editionId: 1,
      exporteLe: '2026-12-01T00:00:00.000Z',
      simulationIdOrigine: 'sim-1',
    });
    expect(f.matches).toHaveLength(2);
    expect(f.activites).toHaveLength(1);
    expect(f.surfacages).toHaveLength(1);
    expect(f).not.toHaveProperty('violations');
  });
});

describe('lireFichierSimulation', () => {
  it('CA1 : un export relu sans modification redonne le même planning', () => {
    const r = lireFichierSimulation(fichier(), referentiel());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const s = simulation();
    expect(r.contenu.matches).toEqual(s.matches);
    expect(r.contenu.activites).toEqual(s.activites);
    expect(r.contenu.surfacages).toEqual(s.surfacages);
    expect(r.contenu.matches[0].dateHeure).toBeInstanceOf(Date);
  });

  it('I1 : format ou version inconnus refusés', () => {
    const f = fichier();
    f.format = 'autre';
    expect(lireFichierSimulation(f, referentiel())).toEqual({
      ok: false,
      erreurs: [expect.stringContaining('Format non reconnu')],
    });
    const g = fichier();
    g.version = 2;
    const r = lireFichierSimulation(g, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs[0]).toContain('Version de fichier 2');
  });

  it('I2 : un fichier d’une autre édition est refusé', () => {
    const r = lireFichierSimulation(fichier(), referentiel({ editionId: 9 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs).toEqual([expect.stringContaining("l'édition 1, pas l'édition 9")]);
  });

  it("refuse ce qui n'est pas un objet", () => {
    expect(lireFichierSimulation([], referentiel()).ok).toBe(false);
    expect(lireFichierSimulation(null, referentiel()).ok).toBe(false);
  });

  it('I3 : équipe inconnue ou manquante refusée', () => {
    const f = fichier();
    f.equipes.push({ ref: 'real:99', nom: 'Intrus' });
    f.equipes = f.equipes.filter((e: any) => e.ref !== 'real:2');
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erreurs).toEqual(
        expect.arrayContaining([
          expect.stringContaining('Intrus'),
          expect.stringContaining('Équipe 2'),
        ]),
      );
    }
  });

  it('I3 : identité reprise du serveur, jamais du fichier', () => {
    const f = fichier();
    f.equipes[0].equipeId = 999;
    f.equipes[0].nom = 'Renommée';
    f.matches[0].equipe1Nom = 'Renommée';
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contenu.equipes[0].equipeId).toBe(1);
    expect(r.contenu.matches[0].equipe1Nom).toBe('Équipe 1');
    // Placeholder : nom du fichier conservé.
    expect(r.contenu.matches[1].equipe1Nom).toBe('1er Poule A');
  });

  it('I4 : jour inexistant, date hors jour, numéro en double, phase inconnue', () => {
    const f = fichier();
    f.matches[0].jour = 3;
    f.matches[1].dateHeure = '2026-05-24T10:00:00.000Z';
    f.matches[1].phase = 'DEMI';
    f.surfacages[0].numMatch = 1;
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erreurs).toEqual(
        expect.arrayContaining([
          expect.stringContaining('jour 3 inexistant'),
          expect.stringContaining('ne correspond pas au jour 1'),
          expect.stringContaining('phase « DEMI »'),
          expect.stringContaining('numéro 1 déjà utilisé'),
        ]),
      );
    }
  });

  it('I4 : équipe de match inconnue et match contre soi-même', () => {
    const f = fichier();
    f.matches[0].equipe2Ref = 'real:42';
    f.matches[1].equipe2Ref = f.matches[1].equipe1Ref;
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erreurs).toEqual(
        expect.arrayContaining([
          expect.stringContaining('« real:42 » inconnue'),
          expect.stringContaining('contre elle-même'),
        ]),
      );
    }
  });

  it('I5 : créneau inconnu, type d’activité différent, date différente', () => {
    const f = fichier();
    f.activites.push(
      { ...f.activites[0], creneauId: 77 },
      { ...f.activites[0], creneauId: 2 },
      {
        ...f.activites[0],
        debut: '2026-05-25T11:00:00.000Z',
        fin: '2026-05-25T11:40:00.000Z',
      },
    );
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erreurs).toEqual([
        expect.stringContaining('créneau 77 inconnu'),
        expect.stringContaining('est un « Challenge »'),
        expect.stringContaining('date du créneau 1'),
      ]);
    }
  });

  it('I5 : libellé repris du catalogue', () => {
    const f = fichier();
    f.activites[0].activiteLabel = 'Goûter';
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok && r.contenu.activites[0].activiteLabel).toBe('Repas');
  });

  it('I6 : surfaçage au motif inconnu', () => {
    const f = fichier();
    f.surfacages[0].motif = 'PAUSE';
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
  });

  it('accepte un fichier sans surfaçages ni score, mode recalculé', () => {
    const f = fichier();
    delete f.surfacages;
    delete f.score;
    f.mode = { effectifComplete: true };
    const equipes = [
      ...makeEquipesReelles(2),
      new EquipeSimulation('fictive:1', 'Fictive 1', true, null),
    ];
    f.equipes.push({ ref: 'fictive:1' });
    const r = lireFichierSimulation(f, referentiel({ equipes }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contenu.surfacages).toEqual([]);
    expect(r.contenu.score).toEqual({ penalty: 0, slack: 0 });
    expect(r.contenu.mode).toMatchObject({
      parametresParDefautUtilises: [],
      effectifComplete: true,
    });
  });

  it('borne la liste des erreurs', () => {
    const f = fichier();
    f.matches = Array.from({ length: 50 }, () => ({ numMatch: -1 }));
    const r = lireFichierSimulation(f, referentiel());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erreurs.length).toBe(30);
  });
});
