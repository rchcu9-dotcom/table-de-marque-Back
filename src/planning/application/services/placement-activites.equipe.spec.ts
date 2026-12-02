import { PlacementActivitesService } from './placement-activites.service';
import {
  makeActiviteCatalogue,
  makeActiviteGeneree,
  makeCreneauActivite,
  makeMatchGenere,
} from './__fixtures__/planning.fixtures';

/**
 * Spec planning-violations-5 (K6) : replacement des activités d'une seule
 * équipe avec le critère du moteur (`penaliteCreneau`), et score d'un jour.
 */

const REPAS = 10;
const CHALLENGE = 20;
const h = (hhmm: string) => new Date(`2026-05-23T${hhmm}:00.000Z`);
const MATRICE = { [String(REPAS)]: { match: 45 }, [String(CHALLENGE)]: { match: 60 } };

const equipe = { ref: 'real:1', nom: 'Lyon' };
const match12 = makeMatchGenere({ numMatch: 14, equipe1Ref: 'real:1', equipe2Ref: 'real:2', dateHeure: h('12:00') });
const creneau = (id: number, activiteId: number, debut: string, dureeMin = 30) =>
  makeCreneauActivite({ id, activiteId, heureDebut: h(debut), dureeMin });
const repasActuel = (creneauId: number, debut: string, fin: string) =>
  makeActiviteGeneree({
    creneauId,
    activiteId: REPAS,
    activiteLabel: 'Repas',
    equipeRef: 'real:1',
    equipeNom: 'Lyon',
    debut: h(debut),
    fin: h(fin),
  });

describe('PlacementActivitesService.placerActivitesEquipe', () => {
  const service = new PlacementActivitesService();

  it('choisit le créneau de la même activité qui minimise la pénalité', () => {
    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [match12],
      creneauxDisponibles: [
        creneau(3, REPAS, '11:15'),
        creneau(4, REPAS, '10:00'),
        creneau(5, REPAS, '11:00'),
        creneau(9, CHALLENGE, '09:00'),
      ],
      activitesActuelles: [repasActuel(3, '11:15', '11:45')],
      delaiMinActivite: MATRICE,
    });

    expect(resultat).toEqual([
      { ...repasActuel(3, '11:15', '11:45'), creneauId: 4, debut: h('10:00'), fin: h('10:30') },
    ]);
  });

  it('à pénalité égale, garde le créneau actuel', () => {
    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [match12],
      creneauxDisponibles: [creneau(4, REPAS, '09:00'), creneau(3, REPAS, '10:00')],
      activitesActuelles: [repasActuel(3, '10:00', '10:30')],
      delaiMinActivite: MATRICE,
    });

    expect(resultat[0].creneauId).toBe(3);
  });

  it('à pénalité égale sans créneau actuel disponible, prend le plus tôt', () => {
    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [match12],
      creneauxDisponibles: [creneau(6, REPAS, '10:00'), creneau(4, REPAS, '09:00')],
      activitesActuelles: [repasActuel(3, '11:15', '11:45')],
      delaiMinActivite: MATRICE,
    });

    expect(resultat[0]).toMatchObject({ creneauId: 4, debut: h('09:00') });
  });

  it('sans créneau disponible pour l’activité : elle garde sa place', () => {
    const actuelle = repasActuel(3, '11:15', '11:45');

    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [match12],
      creneauxDisponibles: [creneau(9, CHALLENGE, '09:00')],
      activitesActuelles: [actuelle],
      delaiMinActivite: MATRICE,
    });

    expect(resultat).toEqual([actuelle]);
  });

  it('évite un créneau qui chevauche un match de l’équipe (999)', () => {
    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [match12],
      creneauxDisponibles: [creneau(4, REPAS, '12:10'), creneau(5, REPAS, '11:30')],
      activitesActuelles: [repasActuel(3, '12:10', '12:40')],
      delaiMinActivite: null,
    });

    expect(resultat[0].creneauId).toBe(5);
  });

  it('les activités déjà replacées comptent : pas de chevauchement entre elles, un créneau par activité', () => {
    const challenge = makeActiviteGeneree({
      creneauId: 20,
      activiteId: CHALLENGE,
      activiteLabel: 'Challenge',
      equipeRef: 'real:1',
      equipeNom: 'Lyon',
      debut: h('11:30'),
      fin: h('12:00'),
    });

    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [],
      creneauxDisponibles: [
        creneau(4, REPAS, '09:00'),
        creneau(21, CHALLENGE, '09:00'),
        creneau(22, CHALLENGE, '09:30'),
      ],
      activitesActuelles: [challenge, repasActuel(3, '11:00', '11:30')],
      delaiMinActivite: null,
    });

    // Ordre chronologique : le Repas (11:00) d'abord, à 09:00, puis le
    // Challenge, qui ne peut plus prendre 09:00 sans chevaucher.
    expect(resultat.map((a) => [a.activiteLabel, a.creneauId])).toEqual([
      ['Repas', 4],
      ['Challenge', 22],
    ]);
  });

  it('ignore les matchs des autres équipes', () => {
    const autre = makeMatchGenere({ numMatch: 2, equipe1Ref: 'real:3', equipe2Ref: 'real:4', dateHeure: h('09:00') });

    const resultat = service.placerActivitesEquipe({
      equipe,
      matchesDuJour: [autre],
      creneauxDisponibles: [creneau(4, REPAS, '09:00')],
      activitesActuelles: [repasActuel(3, '11:15', '11:45')],
      delaiMinActivite: null,
    });

    expect(resultat[0].creneauId).toBe(4);
  });
});

describe('PlacementActivitesService.evaluerJour', () => {
  const service = new PlacementActivitesService();

  it('sans déficit : pénalité nulle', () => {
    const score = service.evaluerJour({
      refs: ['real:1', 'real:2'],
      matchesDuJour: [match12],
      assignations: [repasActuel(3, '10:00', '10:30')],
      delaiMinActivite: MATRICE,
    });

    expect(score.penalty).toBe(0);
    expect(score.slack).toBeGreaterThan(0);
  });

  it('un déficit de délai pénalise, proportionnellement au manque', () => {
    const evaluer = (debut: string, fin: string) =>
      service.evaluerJour({
        refs: ['real:1'],
        matchesDuJour: [match12],
        assignations: [repasActuel(3, debut, fin)],
        delaiMinActivite: MATRICE,
      }).penalty;

    const manque10 = evaluer('11:05', '11:25'); // 35 min pour 45 exigées
    const manque20 = evaluer('11:15', '11:35'); // 25 min pour 45 exigées

    expect(manque10).toBeGreaterThan(0);
    expect(manque20).toBeCloseTo(2 * manque10);
  });

  it('même évaluation que le moteur (placerActivitesJour) pour un jour', () => {
    const creneaux = [creneau(4, REPAS, '11:00', 30)];
    const { assignations, score } = service.placerActivitesJour({
      candidats: [equipe],
      matchesDuJour: [match12],
      creneauxDuJour: creneaux,
      activites: [makeActiviteCatalogue({ id: REPAS, label: 'Repas' })],
      delaiMinActivite: MATRICE,
    });

    expect(
      service.evaluerJour({
        refs: [equipe.ref],
        matchesDuJour: [match12],
        assignations,
        delaiMinActivite: MATRICE,
      }),
    ).toEqual(score);
  });

  it('matrice absente : aucun délai exigé', () => {
    expect(
      service.evaluerJour({
        refs: ['real:1'],
        matchesDuJour: [match12],
        assignations: [repasActuel(3, '11:50', '11:59')],
        delaiMinActivite: null,
      }).penalty,
    ).toBe(0);
  });
});
