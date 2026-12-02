import {
  ModifSimulation,
  SuggestionsCorrectionService,
  TYPES_AVEC_SUGGESTIONS,
  arrondi5Superieur,
} from './suggestions-correction.service';
import {
  ContexteVerification,
  VerificationInput,
  VerificationPlanningService,
} from './verification-planning.service';
import {
  CHALLENGE,
  REPAS,
  act,
  exempleSpec,
  m,
  paris,
} from './__fixtures__/violations-exemple.fixtures';
import { makeSimulationResult } from './__fixtures__/planning.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import { SimulationResult } from '../../domain/entities/simulation-result.entity';
import { ViolationPlanning } from '../../domain/entities/violation-planning.entity';

/**
 * Spec planning-violations-5 (K2 à K5) : candidats, décalages, filtres,
 * libellés. Vérification réelle (VerificationPlanningService) pour les
 * critères 1 et 2 ; vérification simulée pour isoler le calcul des candidats.
 */

const ID_LYON = 'DELAI:ref:11:a:3:ref:11+m:14';
const PHOTO = 3;

const verification = new VerificationPlanningService();
const service = new SuggestionsCorrectionService();

function simulationDe(input: VerificationInput): SimulationResult {
  const detail = verification.verifierDetail(input);
  return makeSimulationResult({
    id: 'sim-1',
    equipes: input.equipes,
    matches: input.matches,
    activites: input.activites,
    surfacages: input.surfacages ?? [],
    violations: detail.map((v) => v.message),
    violationsDetail: detail,
  });
}

const contexteDe = (input: VerificationInput): ContexteVerification => ({
  jours: input.jours,
  delaiMinActivite: input.delaiMinActivite,
  nbPatinoires: input.nbPatinoires,
});

/** Vérification complète sur la copie modifiée (comme `verifierABlanc`). */
const verifierReel =
  (input: VerificationInput, simulation: SimulationResult) =>
  (modif: ModifSimulation) =>
    verification.verifierDetail({
      ...input,
      matches: modif.matches ?? simulation.matches,
      activites: modif.activites ?? simulation.activites,
    });

function violation(simulation: SimulationResult, pred: (v: ViolationPlanning) => boolean) {
  const v = simulation.violationsDetail.find(pred);
  if (!v) throw new Error('violation introuvable dans la fixture');
  return v;
}

describe('arrondi5Superieur', () => {
  it.each([
    [32, 35],
    [35, 35],
    [1, 5],
    [13, 15],
    [43, 45],
    [0, 0],
  ])('%i → %i', (min, attendu) => {
    expect(arrondi5Superieur(min)).toBe(attendu);
  });
});

describe('SuggestionsCorrectionService — critère 1 (fixture des violations réelles)', () => {
  const input = exempleSpec();
  const simulation = simulationDe(input);

  it('la fixture contient 4 violations dont la violation Lyon visée', () => {
    expect(simulation.violations).toHaveLength(4);
    expect(simulation.violationsDetail.map((v) => v.id)).toContain(ID_LYON);
  });

  it('première suggestion : « Avancer le Repas de Lyon de 35 min (11:15 → 10:40) », 4 → 3', () => {
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    expect(suggestions[0]).toEqual({
      id: 'a:3:ref:11:-35',
      libelle: 'Avancer le Repas de Lyon de 35 min (11:15 → 10:40)',
      cible: { kind: 'activite', creneauId: 3, equipeRef: 'ref:11' },
      nouvelleHeure: paris('10:40'),
      decalageMin: -35,
      delta: { avant: 4, apres: 3, bloquantesAvant: 2, bloquantesApres: 2 },
    });
  });

  it('seconde suggestion : retarder le match n°14, patinoire libre', () => {
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    expect(suggestions).toHaveLength(2);
    expect(suggestions[1]).toMatchObject({
      id: 'm:14:35',
      libelle: 'Retarder le match n°14 (Lyon – Cergy) de 35 min (12:00 → 12:35)',
      cible: { kind: 'match', numMatch: 14 },
      nouvelleHeure: paris('12:35'),
      decalageMin: 35,
      delta: { avant: 4, apres: 3 },
    });
  });

  it('la simulation d’origine n’est pas modifiée (vérification sur une copie)', () => {
    const v = violation(simulation, (x) => x.id === ID_LYON);
    const activitesAvant = simulation.activites;
    const repasAvant = { ...simulation.activites[2] };
    const matchsAvant = simulation.matches;

    service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    expect(simulation.activites).toBe(activitesAvant);
    expect(simulation.activites[2]).toEqual(repasAvant);
    expect(simulation.matches).toBe(matchsAvant);
    expect(simulation.matches[2].dateHeure).toEqual(paris('12:00'));
  });

  it('chevauchement : déficit arrondi, l’activité suivante est retardée, le match précédent avancé', () => {
    const v = violation(simulation, (x) => x.type === 'CHEVAUCHEMENT' && x.equipe?.ref === 'ref:10');

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    // Chevauchement de 13 min, aucun délai exigé match → Repas : 15 min.
    expect(suggestions.map((s) => s.libelle)).toEqual([
      'Retarder le Repas de Neuilly de 15 min (09:27 → 09:42)',
      'Avancer le match n°5 (Neuilly – Brest) de 15 min (09:00 → 08:45)',
    ]);
    expect(suggestions[0].delta).toEqual({ avant: 4, apres: 3, bloquantesAvant: 2, bloquantesApres: 1 });
  });
});

describe('SuggestionsCorrectionService — déficit d’un chevauchement', () => {
  it('ajoute le délai exigé entre les deux éléments, pour ne pas créer un délai insuffisant', () => {
    const input = exempleSpec();
    input.delaiMinActivite = { ...input.delaiMinActivite, match: { [String(REPAS)]: 30 } };
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.type === 'CHEVAUCHEMENT' && x.equipe?.ref === 'ref:10');

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    // 13 min de chevauchement + 30 min exigées = 43 → 45.
    expect(suggestions[0]).toMatchObject({
      libelle: 'Retarder le Repas de Neuilly de 45 min (09:27 → 10:12)',
      decalageMin: 45,
    });
    const apres = verifierReel(input, simulation)({
      activites: simulation.activites.map((a) =>
        a.creneauId === 1 ? { ...a, debut: paris('10:12'), fin: paris('10:52') } : a,
      ),
    });
    expect(apres.some((x) => x.equipe?.ref === 'ref:10')).toBe(false);
  });

  it('un chevauchement devenu délai insuffisant sur la même paire n’est pas résolu', () => {
    const input = exempleSpec();
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.type === 'CHEVAUCHEMENT' && x.equipe?.ref === 'ref:10');
    const devenuDelai: ViolationPlanning = { ...v, id: 'DELAI:autre-id', type: 'DELAI', gravite: 'avertissement' };

    const suggestions = service.suggerer(simulation, v, contexteDe(input), () => [devenuDelai]);

    expect(suggestions).toEqual([]);
  });
});

describe('SuggestionsCorrectionService — critère 2 : filtre des bloquantes', () => {
  it('une suggestion qui créerait un chevauchement n’est pas proposée', () => {
    const input = exempleSpec();
    // Photo de Lyon 10:30–10:50 : avancer le Repas à 10:40 la chevaucherait.
    input.activites = [...input.activites, act(8, 'ref:11', PHOTO, 'Photo', paris('10:30'), paris('10:50'))];
    const simulation = simulationDe(input);
    expect(simulation.violations).toHaveLength(4);
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifierReel(input, simulation));

    expect(suggestions.map((s) => s.libelle)).toEqual([
      'Retarder le match n°14 (Lyon – Cergy) de 35 min (12:00 → 12:35)',
    ]);
    expect(suggestions[0].delta.bloquantesApres).toBeLessThanOrEqual(suggestions[0].delta.bloquantesAvant);
  });

  it('candidat résolvant la violation mais ajoutant une bloquante : écarté', () => {
    const input = exempleSpec();
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.id === ID_LYON);
    const bloquantesActuelles = simulation.violationsDetail.filter((x) => x.gravite === 'bloquante');
    const nouvelle: ViolationPlanning = { ...bloquantesActuelles[0], id: 'CHEVAUCHEMENT:nouveau' };

    const suggestions = service.suggerer(simulation, v, contexteDe(input), () => [
      ...bloquantesActuelles,
      nouvelle,
    ]);

    expect(suggestions).toEqual([]);
  });

  it('aucun candidat valable : réponse vide', () => {
    const input = exempleSpec();
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.id === ID_LYON);

    expect(service.suggerer(simulation, v, contexteDe(input), () => [v])).toEqual([]);
  });
});

describe('SuggestionsCorrectionService — candidats écartés d’emblée', () => {
  const resoutTout = () => [];

  it('un décalage qui change la date (heure de Paris) de l’activité est écarté', () => {
    const input = exempleSpec();
    // Repas 00:05–00:20 puis match à 00:30 : il manque 35 min ; avancer = veille.
    input.matches = [m(14, 'ref:11', 'ref:31', paris('00:30'))];
    input.activites = [act(3, 'ref:11', REPAS, 'Repas', paris('00:05'), paris('00:20'))];
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.type === 'DELAI');

    const suggestions = service.suggerer(simulation, v, contexteDe(input), resoutTout);

    expect(suggestions.map((s) => s.cible)).toEqual([{ kind: 'match', numMatch: 14 }]);
    expect(suggestions[0].libelle).toBe('Retarder le match n°14 (Lyon – Cergy) de 35 min (00:30 → 01:05)');
  });

  it('match à patinoire connue : écarté si un autre match occupe la patinoire à la nouvelle heure', () => {
    const input = exempleSpec();
    input.matches = input.matches.map((x) =>
      x.numMatch === 14 ? m(14, 'ref:11', 'ref:31', paris('12:00'), 27, { patinoire: 1 }) : x,
    );
    input.matches.push(m(30, 'ref:33', 'ref:34', paris('12:30'), 27, { patinoire: 1 }));
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), resoutTout);

    expect(suggestions.map((s) => s.cible.kind)).toEqual(['activite']);
  });

  it('match à patinoire connue : écarté si un surfaçage occupe la patinoire', () => {
    const input = exempleSpec();
    input.matches = input.matches.map((x) =>
      x.numMatch === 14 ? m(14, 'ref:11', 'ref:31', paris('12:00'), 27, { patinoire: 1 }) : x,
    );
    input.surfacages = [new SurfacageGenere(50, 1, 1, paris('12:50'), 20, 'BLOC')];
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), resoutTout);

    expect(suggestions.map((s) => s.cible.kind)).toEqual(['activite']);
  });

  it('autre patinoire occupée à la nouvelle heure : le match reste proposé', () => {
    const input = exempleSpec();
    input.matches = input.matches.map((x) =>
      x.numMatch === 14 ? m(14, 'ref:11', 'ref:31', paris('12:00'), 27, { patinoire: 1 }) : x,
    );
    input.matches.push(m(30, 'ref:33', 'ref:34', paris('12:30'), 27, { patinoire: 2 }));
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.id === ID_LYON);

    const suggestions = service.suggerer(simulation, v, contexteDe(input), resoutTout);

    expect(suggestions.map((s) => s.cible.kind)).toEqual(['activite', 'match']);
  });
});

describe('SuggestionsCorrectionService — ordre des candidats', () => {
  it('deux activités : la seconde (retardée) puis la première (avancée), au plus 2', () => {
    const input = exempleSpec();
    // Repas 10:00–10:30 puis Challenge 10:40 avec 30 min exigées : il manque 20 min.
    input.matches = [];
    input.activites = [
      act(3, 'ref:11', REPAS, 'Repas', paris('10:00'), paris('10:30')),
      act(4, 'ref:11', CHALLENGE, 'Challenge', paris('10:40'), paris('11:10')),
    ];
    input.delaiMinActivite = { [String(REPAS)]: { [String(CHALLENGE)]: 30 } };
    const simulation = simulationDe(input);
    const v = violation(simulation, (x) => x.type === 'DELAI');
    const verifier = jest.fn(verifierReel(input, simulation));

    const suggestions = service.suggerer(simulation, v, contexteDe(input), verifier);

    expect(suggestions.map((s) => s.libelle)).toEqual([
      'Retarder le Challenge de Lyon de 20 min (10:40 → 11:00)',
      'Avancer le Repas de Lyon de 20 min (10:00 → 09:40)',
    ]);
    expect(verifier).toHaveBeenCalledTimes(2);
  });

  it('deux matchs : seul le second est déplacé, en le retardant', () => {
    const simulation = makeSimulationResult({
      matches: [m(1, 'ref:11', 'ref:31', paris('10:00')), m(2, 'ref:11', 'ref:32', paris('10:30'))],
    });
    const [m1, m2] = simulation.matches;
    const v: ViolationPlanning = {
      id: 'DELAI:ref:11:m:1+m:2',
      type: 'DELAI',
      gravite: 'avertissement',
      jour: 1,
      equipe: { ref: 'ref:11', nom: 'Lyon' },
      elements: [
        { kind: 'match', numMatch: 1, debut: m1.dateHeure, fin: paris('10:27'), patinoire: null },
        { kind: 'match', numMatch: 2, debut: m2.dateHeure, fin: paris('10:57'), patinoire: null },
      ],
      exigeMin: 20,
      constateMin: 3,
      manqueMin: 17,
      message: '',
    };

    const suggestions = service.suggerer(simulation, v, { jours: [], delaiMinActivite: null, nbPatinoires: 2 }, () => []);

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ cible: { kind: 'match', numMatch: 2 }, decalageMin: 20 });
  });
});

describe('SuggestionsCorrectionService — types sans suggestion', () => {
  it('TYPES_AVEC_SUGGESTIONS = DELAI et CHEVAUCHEMENT', () => {
    expect([...TYPES_AVEC_SUGGESTIONS]).toEqual(['DELAI', 'CHEVAUCHEMENT']);
  });

  it.each(['HORS_HORAIRES', 'PATINOIRE', 'DEPENDANCE', 'EQUIPES_FICTIVES'] as const)(
    '%s : aucune suggestion, aucune vérification',
    (type) => {
      const input = exempleSpec();
      const simulation = simulationDe(input);
      const v = { ...violation(simulation, (x) => x.id === ID_LYON), type };
      const verifier = jest.fn(() => []);

      expect(service.suggerer(simulation, v, contexteDe(input), verifier)).toEqual([]);
      expect(verifier).not.toHaveBeenCalled();
    },
  );

  it('violation sans équipe : aucune suggestion', () => {
    const input = exempleSpec();
    const simulation = simulationDe(input);
    const v = { ...violation(simulation, (x) => x.id === ID_LYON), equipe: null };

    expect(service.suggerer(simulation, v, contexteDe(input), () => [])).toEqual([]);
  });
});
