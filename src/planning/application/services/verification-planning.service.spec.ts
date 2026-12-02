import { VerificationPlanningService } from './verification-planning.service';
import {
  makeActiviteGeneree,
  makeEquipesReelles,
  makeJour,
  makeMatchGenere,
} from './__fixtures__/planning.fixtures';

const HEURE_DEBUT = new Date('2026-05-23T09:00:00.000Z');
const HEURE_FIN = new Date('2026-05-23T21:30:00.000Z');
const REPAS_ID = 10;

function baseJour() {
  return makeJour({ numeroJour: 1, heureDebut: HEURE_DEBUT, heureFin: HEURE_FIN });
}

describe('VerificationPlanningService', () => {
  let service: VerificationPlanningService;

  beforeEach(() => {
    service = new VerificationPlanningService();
  });

  it("ne remonte aucune violation sur un planning propre sans équipe fictive", () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        dureeMin: 27,
      }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(2),
    });
    expect(violations).toEqual([]);
  });

  it("détecte un conflit d'équipe (deux activités qui se chevauchent)", () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        dureeMin: 27,
      }),
      makeMatchGenere({
        numMatch: 2,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:3',
        dateHeure: new Date('2026-05-23T09:10:00.000Z'),
        dureeMin: 27,
      }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(3),
    });
    // Spec planning-violations-2 : nom d'équipe, numéro et adversaire, horaires de Paris.
    expect(violations).toContain(
      'Équipe 1 — J1 : match n°1 contre Équipe 2 (11:00–11:27) chevauche match n°2 contre Équipe 3 (11:10–11:37) de 17 min',
    );
  });

  it('détecte un dépassement de la plage horaire journalière pour un match (avant le début)', () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T08:30:00.000Z'),
        dureeMin: 20,
      }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(2),
    });
    expect(violations.some((v) => v.includes('avant le début de la journée'))).toBe(true);
  });

  it('détecte un dépassement de la plage horaire journalière pour un match (après la fin)', () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T21:20:00.000Z'),
        dureeMin: 27,
      }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(2),
    });
    expect(violations.some((v) => v.includes('après la fin de la journée'))).toBe(true);
  });

  it("ne vérifie plus les bornes de journée pour une activité (§2.3 : aucun lien créneau ↔ jour en v1)", () => {
    const jour = baseJour();
    // Activité largement hors de la plage horaire du jour (avant 09:00) :
    // ne doit produire aucune violation de bornes, contrairement à un match.
    const activites = [
      makeActiviteGeneree({
        equipeRef: 'real:1',
        activiteId: REPAS_ID,
        debut: new Date('2026-05-23T03:00:00.000Z'),
        fin: new Date('2026-05-23T03:40:00.000Z'),
      }),
    ];
    const violations = service.verifier({
      matches: [],
      activites,
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(1),
    });
    expect(violations.some((v) => v.includes('avant le début de la journée'))).toBe(false);
    expect(violations.some((v) => v.includes('après la fin de la journée'))).toBe(false);
  });

  it('détecte un délai minimum non respecté entre un match et une activité du catalogue, avec le déficit en minutes', () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        dureeMin: 27,
      }),
    ];
    const activites = [
      makeActiviteGeneree({
        equipeRef: 'real:1',
        activiteId: REPAS_ID,
        debut: new Date('2026-05-23T09:30:00.000Z'),
        fin: new Date('2026-05-23T10:00:00.000Z'),
      }),
    ];
    const violations = service.verifier({
      matches,
      activites,
      jours: [jour],
      // Clé générique désormais : String(activiteId) au lieu du littéral 'repas'.
      delaiMinActivite: { match: { [REPAS_ID]: 60 } },
      nbPatinoires: 2,
      equipes: makeEquipesReelles(2),
    });
    expect(violations).toContain(
      "Équipe 1 — J1 : match n°1 contre Équipe 2 (11:00–11:27) puis Repas (11:30) : 3 min d'écart, 60 min exigées (il manque 57 min)",
    );
  });

  it('ne signale aucun délai insuffisant quand le gap respecte la matrice', () => {
    const jour = baseJour();
    const matches = [
      makeMatchGenere({
        numMatch: 1,
        jour: 1,
        equipe1Ref: 'real:1',
        equipe2Ref: 'real:2',
        dateHeure: new Date('2026-05-23T09:00:00.000Z'),
        dureeMin: 27,
      }),
    ];
    const activites = [
      makeActiviteGeneree({
        equipeRef: 'real:1',
        activiteId: REPAS_ID,
        debut: new Date('2026-05-23T10:30:00.000Z'),
        fin: new Date('2026-05-23T11:00:00.000Z'),
      }),
    ];
    const violations = service.verifier({
      matches,
      activites,
      jours: [jour],
      delaiMinActivite: { match: { [REPAS_ID]: 60 } },
      nbPatinoires: 2,
      equipes: makeEquipesReelles(2),
    });
    expect(violations.some((v) => v.includes('délai'))).toBe(false);
  });

  it('détecte une surcharge de patinoires (plus de matchs simultanés que de patinoires disponibles)', () => {
    const jour = baseJour();
    const meme = new Date('2026-05-23T09:00:00.000Z');
    const matches = [
      makeMatchGenere({ numMatch: 1, jour: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: meme }),
      makeMatchGenere({ numMatch: 2, jour: 1, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: meme }),
      makeMatchGenere({ numMatch: 3, jour: 1, equipe1Ref: 'real:5', equipe2Ref: 'real:6', dateHeure: meme }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(6),
    });
    expect(violations.some((v) => v.includes('matchs simultanés'))).toBe(true);
  });

  it("ne signale pas de surcharge patinoires quand le nombre de matchs simultanés est couvert", () => {
    const jour = baseJour();
    const meme = new Date('2026-05-23T09:00:00.000Z');
    const matches = [
      makeMatchGenere({ numMatch: 1, jour: 1, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: meme }),
      makeMatchGenere({ numMatch: 2, jour: 1, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: meme }),
    ];
    const violations = service.verifier({
      matches,
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(4),
    });
    expect(violations.some((v) => v.includes('matchs simultanés'))).toBe(false);
  });

  it("signale la présence d'équipes fictives (bloquant par défaut pour la confirmation)", () => {
    const jour = baseJour();
    const equipes = [
      ...makeEquipesReelles(1),
      { ref: 'fictive:1', nom: 'Équipe 1', fictive: true, equipeId: null } as any,
    ];
    const violations = service.verifier({
      matches: [],
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes,
    });
    expect(violations.some((v) => v.includes('équipe(s) fictive(s)'))).toBe(true);
  });

  it("ne signale rien sur les équipes fictives si toutes les équipes sont réelles", () => {
    const jour = baseJour();
    const violations = service.verifier({
      matches: [],
      activites: [],
      jours: [jour],
      delaiMinActivite: null,
      nbPatinoires: 2,
      equipes: makeEquipesReelles(4),
    });
    expect(violations.some((v) => v.includes('fictive'))).toBe(false);
  });
});

/**
 * Spec planning-ordonnancement-patinoire-et-surfacage (O12) : hors horaires par
 * match, chevauchements par patinoire (matchs et surfaçages), dépendances.
 * Heures affichées à Paris : le 23/05/2026 est en CEST (UTC+2).
 */
describe('VerificationPlanningService — ordonnancement sur la patinoire (O12)', () => {
  const service = new VerificationPlanningService();
  const verifier = (over: Partial<Parameters<VerificationPlanningService['verifier']>[0]>) =>
    service.verifier({
      matches: [],
      activites: [],
      jours: [baseJour()],
      delaiMinActivite: null,
      nbPatinoires: 1,
      equipes: makeEquipesReelles(8),
      ...over,
    });
  const a = (hhmm: string) => new Date(`2026-05-23T${hhmm}:00.000Z`);

  it('§2.9 : un seul message « hors horaires » par match (et non par équipe), heure de Paris', () => {
    const violations = verifier({
      matches: [makeMatchGenere({ numMatch: 38, dateHeure: a('21:20'), dureeMin: 27 })],
    });
    expect(violations).toEqual([
      'Match n°38 (jour 1) hors horaires : fin 23:47 après la fin de la journée (23:30)',
    ]);
  });

  it('§2.9 : début avant l’ouverture du jour', () => {
    const violations = verifier({
      matches: [makeMatchGenere({ numMatch: 3, dateHeure: a('08:30'), dureeMin: 20 })],
    });
    expect(violations).toEqual([
      'Match n°3 (jour 1) hors horaires : début 10:30 avant le début de la journée (11:00)',
    ]);
  });

  it('match sans jour connu : aucun contrôle d’horaire (ajustement manuel, jours = [])', () => {
    expect(
      verifier({ jours: [], matches: [makeMatchGenere({ dateHeure: a('23:00') })] }),
    ).toEqual([]);
  });

  it('patinoire connue : chevauchement décalé entre deux matchs de la même patinoire', () => {
    const violations = verifier({
      nbPatinoires: 2,
      matches: [
        makeMatchGenere({ numMatch: 1, dateHeure: a('09:00'), patinoire: 1 }),
        makeMatchGenere({ numMatch: 2, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: a('09:10'), patinoire: 1 }),
        makeMatchGenere({ numMatch: 3, equipe1Ref: 'real:5', equipe2Ref: 'real:6', dateHeure: a('09:10'), patinoire: 2 }),
      ],
    });
    expect(violations).toEqual(['Jour 1, patinoire 1 : match n°2 chevauche match n°1 (17 min)']);
  });

  it('patinoire connue : un match qui empiète sur un surfaçage est signalé ; bord à bord, rien', () => {
    const match = makeMatchGenere({ numMatch: 2, dateHeure: a('09:47'), patinoire: 1 });
    const surfacage = (debut: string) =>
      ({ numMatch: 9, jour: 1, patinoire: 1, debut: a(debut), dureeMin: 20, motif: 'BLOC' }) as const;
    expect(verifier({ matches: [match], surfacages: [surfacage('09:27')] })).toEqual([]);
    expect(verifier({ matches: [match], surfacages: [surfacage('09:30')] })).toEqual([
      'Jour 1, patinoire 1 : match n°2 chevauche surfaçage de 11:30 (3 min)',
    ]);
  });

  it('patinoires différentes ou jours différents : aucun chevauchement', () => {
    expect(
      verifier({
        nbPatinoires: 2,
        matches: [
          makeMatchGenere({ numMatch: 1, dateHeure: a('09:00'), patinoire: 1 }),
          makeMatchGenere({ numMatch: 2, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: a('09:00'), patinoire: 2 }),
          makeMatchGenere({ numMatch: 3, jour: 2, equipe1Ref: 'real:5', equipe2Ref: 'real:6', dateHeure: a('09:00'), patinoire: 1 }),
        ],
      }),
    ).toEqual([]);
  });

  it('patinoire inconnue (ancien moteur, TA_MATCHS) : règle historique des départs identiques', () => {
    const violations = verifier({
      matches: [
        makeMatchGenere({ numMatch: 1, dateHeure: a('09:00') }),
        makeMatchGenere({ numMatch: 2, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: a('09:00') }),
      ],
    });
    expect(violations).toEqual(['Jour 1 : 2 matchs simultanés pour 1 patinoire(s) disponible(s)']);
  });

  describe('§2.7 : dépendances', () => {
    const poule = [
      makeMatchGenere({ numMatch: 1, groupeId: 12, dateHeure: a('09:00') }),
      makeMatchGenere({ numMatch: 2, groupeId: 12, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: a('09:27') }), // fin 09:54
    ];
    const demi = (debut: string) =>
      makeMatchGenere({
        numMatch: 3,
        groupeId: 14,
        equipe1Ref: 'placeholder:groupe-12-rang-1',
        equipe2Ref: 'placeholder:groupe-12-rang-2',
        dateHeure: a(debut),
        dureeMin: 33,
      });

    it('poule source : délai de clôture exigé', () => {
      const groupesPoule = new Set([12]);
      expect(
        verifier({ matches: [...poule, demi('10:37')], delaiClotureClassementMin: 43, groupesPoule }),
      ).toEqual([]);
      expect(
        verifier({ matches: [...poule, demi('10:30')], delaiClotureClassementMin: 43, groupesPoule }),
      ).toEqual([
        'Match n°3 (jour 1) : commence à 12:30, avant la clôture du groupe source 12 (12:37)',
      ]);
    });

    it('groupe source qui n’est pas une poule : seule la fin de son dernier match compte', () => {
      expect(verifier({ matches: [...poule, demi('09:54')], delaiClotureClassementMin: 43 })).toEqual([]);
      expect(verifier({ matches: [...poule, demi('09:50')] })).toHaveLength(1);
    });

    it('source jouée un autre jour : aucune contrainte', () => {
      const autreJour = makeMatchGenere({
        numMatch: 3,
        jour: 2,
        groupeId: 14,
        equipe1Ref: 'placeholder:groupe-12-rang-1',
        equipe2Ref: 'placeholder:groupe-12-rang-2',
        dateHeure: a('08:00'),
      });
      expect(
        verifier({ jours: [], matches: [...poule, autreJour], delaiClotureClassementMin: 43, groupesPoule: new Set([12]) }),
      ).toEqual([]);
    });
  });
});
