import { a, T0 } from '../__fixtures__/evenements.memoire';
import {
  calculerHeureReelle,
  construireSegments,
  PointChrono,
} from './heure-reelle';

const demarre = (s: number, temps: number): PointChrono => ({
  type: 'CHRONO_DEMARRE',
  survenuAt: a(s),
  tempsJeuSecondes: temps,
});
const arrete = (s: number, temps: number): PointChrono => ({
  type: 'CHRONO_ARRETE',
  survenuAt: a(s),
  tempsJeuSecondes: temps,
});
const SAISIE = a(9_999);
const dater = (points: PointChrono[], temps: number, saisie = SAISIE) =>
  calculerHeureReelle(construireSegments(points, saisie), temps, saisie);

describe('construireSegments', () => {
  it('forme un segment par couple démarrage → arrêt', () => {
    const segments = construireSegments(
      [
        demarre(0, 0),
        arrete(300, 300),
        demarre(400, 300),
        arrete(500, 400),
      ],
      SAISIE,
    );
    expect(segments).toEqual([
      { debutAt: a(0), finAt: a(300), debutSecondes: 0, finSecondes: 300 },
      { debutAt: a(400), finAt: a(500), debutSecondes: 300, finSecondes: 400 },
    ]);
  });

  it('ignore un arrêt sans démarrage', () => {
    expect(construireSegments([arrete(10, 200)], SAISIE)).toEqual([]);
  });

  it('démarrage sans arrêt : segment ouvert, borné par l’instant donné et tronqué à la seconde', () => {
    expect(construireSegments([demarre(20, 200)], a(50.9))).toEqual([
      {
        debutAt: a(20),
        finAt: a(50.9),
        debutSecondes: 200,
        finSecondes: 230,
      },
    ]);
  });

  it('instant antérieur au démarrage : segment vide, jamais de durée négative', () => {
    const [segment] = construireSegments([demarre(20, 200)], a(19));
    expect(segment.finSecondes).toBe(200);
  });
});

describe('calculerHeureReelle', () => {
  it('critère 3 : exemple de la spec (démarré à 0, arrêté à 5:00, but à 298 s)', () => {
    expect(dater([demarre(0, 0), arrete(300, 300)], 298)).toEqual({
      survenuAt: new Date('2027-05-15T08:04:58.000Z'),
      precision: 'CHRONO',
    });
  });

  it('critère 4 : au temps exact d’un arrêt, date de cet arrêt et non de la reprise', () => {
    const points = [
      demarre(0, 0),
      arrete(300, 300),
      demarre(420, 300),
      arrete(520, 400),
    ];
    expect(dater(points, 300).survenuAt).toEqual(a(300));
    expect(dater(points, 301).survenuAt).toEqual(a(421));
  });

  it('à la fin du segment, garde les millisecondes de l’arrêt (chrono tronqué à la seconde)', () => {
    expect(dater([demarre(0, 0), arrete(300.9, 300)], 300).survenuAt).toEqual(
      a(300.9),
    );
  });

  it('critère 5 : chrono reculé puis reparti, le segment le plus récent l’emporte', () => {
    const points = [
      demarre(0, 0),
      arrete(300, 300),
      demarre(600, 100),
      arrete(700, 200),
    ];
    expect(dater(points, 150).survenuAt).toEqual(a(650));
    expect(dater(points, 250).survenuAt).toEqual(a(250));
  });

  it('critère 5 : chrono avancé à la main, temps couvert par aucun segment → SAISIE', () => {
    const points = [
      demarre(0, 0),
      arrete(100, 100),
      demarre(200, 500),
      arrete(300, 600),
    ];
    expect(dater(points, 300)).toEqual({
      survenuAt: SAISIE,
      precision: 'SAISIE',
    });
  });

  it('temps de jeu 0 : début du premier segment', () => {
    const points = [
      demarre(5, 0),
      arrete(100, 95),
      demarre(200, 0),
      arrete(300, 100),
    ];
    expect(dater(points, 0)).toEqual({ survenuAt: a(5), precision: 'CHRONO' });
  });

  it('temps de jeu 0 alors que le journal commence en cours de match → SAISIE', () => {
    expect(dater([demarre(0, 200), arrete(100, 300)], 0).precision).toBe(
      'SAISIE',
    );
  });

  // docs/specs/tdm-saisie-chrono-en-marche-et-couleurs-statut.md, critère 7.
  describe('saisie chrono en marche', () => {
    it('critère 7 : démarré à 0, but à 04:58 saisi 6 min après, sans arrêt', () => {
      expect(dater([demarre(0, 0)], 298, a(360))).toEqual({
        survenuAt: new Date('2027-05-15T08:04:58.000Z'),
        precision: 'CHRONO',
      });
    });

    it('temps au-delà du chrono courant → SAISIE', () => {
      expect(dater([demarre(0, 0)], 361, a(360))).toEqual({
        survenuAt: a(360),
        precision: 'SAISIE',
      });
    });

    it('après une reprise : période en cours et période précédente', () => {
      const points = [demarre(0, 0), arrete(300, 300), demarre(420, 300)];
      expect(dater(points, 310, a(500)).survenuAt).toEqual(a(430));
      expect(dater(points, 298, a(500)).survenuAt).toEqual(a(298));
      expect(dater(points, 300, a(500)).survenuAt).toEqual(a(300));
    });

    it('temps de jeu 0 : heure du démarrage', () => {
      expect(dater([demarre(5, 0)], 0, a(60))).toEqual({
        survenuAt: a(5),
        precision: 'CHRONO',
      });
    });

    it('même date, que le but soit saisi avant ou après l’arrêt', () => {
      const avant = dater([demarre(0, 0)], 298, a(310));
      const apres = dater([demarre(0, 0), arrete(320, 320)], 298, a(400));
      expect(avant).toEqual(apres);
    });
  });

  it('aucun historique du chrono → SAISIE', () => {
    expect(dater([], 0).precision).toBe('SAISIE');
    expect(dater([], 120).precision).toBe('SAISIE');
    expect(T0).toEqual(a(0));
  });
});
