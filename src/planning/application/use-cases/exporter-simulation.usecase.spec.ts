import { NotFoundException } from '@nestjs/common';
import { ExporterSimulationUseCase } from './exporter-simulation.usecase';
import { PlanningSimulationCacheService } from '../services/planning-simulation-cache.service';
import {
  makeActiviteGeneree,
  makeEquipe,
  makeMatchGenere,
  makeSimulationResult,
} from '../services/__fixtures__/planning.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';

describe('ExporterSimulationUseCase', () => {
  it("lève NotFoundException si aucune simulation n'est en cache pour cette édition", () => {
    const useCase = new ExporterSimulationUseCase(new PlanningSimulationCacheService());
    expect(() => useCase.execute(1, 'sim-1')).toThrow(NotFoundException);
  });

  it("lève NotFoundException si l'id ne correspond plus au slot courant (simulation remplacée)", () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1 }));
    cache.set(1, makeSimulationResult({ id: 'sim-2', editionId: 1 }));
    const useCase = new ExporterSimulationUseCase(cache);
    expect(() => useCase.execute(1, 'sim-1')).toThrow(NotFoundException);
  });

  it('génère un document HTML autonome contenant le score et les violations', () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      id: 'sim-1',
      editionId: 1,
      score: { penalty: 12, slack: 34 },
      violations: ['1 équipe fictive présente'],
    });
    cache.set(1, simulation);
    const useCase = new ExporterSimulationUseCase(cache);

    const html = useCase.execute(1, 'sim-1');

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('"penalty":12');
    expect(html).toContain('"slack":34');
    expect(html).toContain('1 équipe fictive présente');
  });

  it('regroupe les matchs et activités par équipe, en distinguant les équipes fictives', () => {
    const cache = new PlanningSimulationCacheService();
    const equipes = [
      makeEquipe({ ref: 'real:1', nom: 'Les Aigles', fictive: false }),
      makeEquipe({ ref: 'fictive:1', nom: 'Équipe 1', fictive: true, equipeId: null }),
    ];
    const matches = [
      makeMatchGenere({
        equipe1Ref: 'real:1',
        equipe1Nom: 'Les Aigles',
        equipe2Ref: 'fictive:1',
        equipe2Nom: 'Équipe 1',
      }),
    ];
    const simulation = makeSimulationResult({ id: 'sim-1', editionId: 1, equipes, matches, activites: [] });
    cache.set(1, simulation);
    const useCase = new ExporterSimulationUseCase(cache);

    const html = useCase.execute(1, 'sim-1');

    expect(html).toContain('"nom":"Les Aigles"');
    expect(html).toContain('"fictive":true');
  });

  it('inclut les activités du catalogue (label générique, plus de REPAS/CHALLENGE figés) dans les lignes correspondantes', () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      id: 'sim-1',
      editionId: 1,
      matches: [],
      activites: [
        makeActiviteGeneree({
          equipeRef: 'real:1',
          equipeNom: 'Équipe 1',
          activiteId: 10,
          activiteLabel: 'Repas',
        }),
      ],
    });
    cache.set(1, simulation);
    const useCase = new ExporterSimulationUseCase(cache);

    const html = useCase.execute(1, 'sim-1');

    expect(html).toContain('"label":"Repas"');
    expect(html).toContain('"activiteId":10');
  });

  it('affiche le libellé placeholder (equipeNom) pour une activité sans match associé ce jour-là, au lieu de la ref technique brute', () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      id: 'sim-1',
      editionId: 1,
      matches: [],
      activites: [
        makeActiviteGeneree({
          equipeRef: 'placeholder:poule-A-rang-1',
          equipeNom: '1er Poule A',
          activiteId: 10,
          activiteLabel: 'Repas',
        }),
      ],
    });
    cache.set(1, simulation);
    const useCase = new ExporterSimulationUseCase(cache);

    const html = useCase.execute(1, 'sim-1');

    expect(html).toContain('"nom":"1er Poule A"');
    expect(html).not.toContain('"nom":"placeholder:poule-A-rang-1"');
  });

  it('reste générique pour une activité arbitraire du catalogue (au-delà de Repas/Challenge)', () => {
    const cache = new PlanningSimulationCacheService();
    const simulation = makeSimulationResult({
      id: 'sim-1',
      editionId: 1,
      matches: [],
      activites: [
        makeActiviteGeneree({
          equipeRef: 'real:1',
          equipeNom: 'Équipe 1',
          activiteId: 99,
          activiteLabel: 'Photo officielle',
        }),
      ],
    });
    cache.set(1, simulation);
    const useCase = new ExporterSimulationUseCase(cache);

    const html = useCase.execute(1, 'sim-1');

    expect(html).toContain('"label":"Photo officielle"');
  });
});

describe('ExporterSimulationUseCase — violations lisibles et export sûr (spec planning-violations-2)', () => {
  const PIEGE = '</script><img src=x onerror=alert(1)><!--';

  function exporter(overrides: Parameters<typeof makeSimulationResult>[0]) {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1, ...overrides }));
    return new ExporterSimulationUseCase(cache).execute(1, 'sim-1');
  }
  const script = (html: string) => html.split('<script>')[1].split('</script>')[0];
  const donnees = (html: string) => JSON.parse(/const DATA = (.*);\n/.exec(html)![1]);

  it('critère 4 : affiche les nouveaux messages, à l’identique et dans l’ordre', () => {
    const violations = [
      'Neuilly — J1 : match n°5 contre Brest (09:00–09:40) chevauche Repas (09:27–10:07) de 13 min',
      "Lyon — J1 : Repas (11:15–11:47) puis match n°14 contre Cergy (12:00) : 13 min d'écart, 45 min exigées (il manque 32 min)",
    ];
    const html = exporter({ violations });

    expect(donnees(html).violations).toEqual(violations);
  });

  it('M9 : un nom piégé ne ferme pas le script et n’injecte aucune balise', () => {
    const html = exporter({
      equipes: [makeEquipe({ ref: 'real:1', nom: PIEGE })],
      matches: [makeMatchGenere({ equipe1Ref: 'real:1', equipe1Nom: PIEGE })],
      activites: [makeActiviteGeneree({ equipeNom: PIEGE, activiteLabel: `<b>${PIEGE}</b>` })],
      violations: [`${PIEGE} — J1 : test`],
    });

    expect(html.match(/<\/script>/gi)).toHaveLength(1);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<!--');
    expect(html).not.toContain('<b>');
    // Le script reste du JavaScript valide, et les données sont intactes une fois relues.
    expect(() => new Function(script(html))).not.toThrow();
    expect(donnees(html).violations).toEqual([`${PIEGE} — J1 : test`]);
  });

  it('M9 : violations et légende rendues en texte, jamais par innerHTML', () => {
    const js = script(exporter({ violations: ['x'] }));

    expect(js).not.toMatch(/v\.innerHTML|item\.innerHTML/);
    expect(js).toContain('ligne.textContent');
    expect(js).toContain('createTextNode');
  });

  it('M9 : les infobulles échappent adversaire et libellé d’activité', () => {
    const js = script(exporter({}));

    expect(js).toContain('esc(m.adversaire)');
    expect(js).toContain('esc(a.label)');
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const esc = new Function(`${/function esc\(texte\) \{[\s\S]*?\n\}/.exec(js)![0]}; return esc;`)() as (
      t: unknown,
    ) => string;
    expect(esc(`<b a="1">'&'</b>`)).toBe('&lt;b a=&quot;1&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;');
    expect(esc(42)).toBe('42');
  });
});

describe('ExporterSimulationUseCase — lignes « Glace » (spec planning-ordonnancement-patinoire-et-surfacage)', () => {
  /** Données injectées dans le document (`const DATA = …;`). */
  const donnees = (html: string) => JSON.parse(/const DATA = (.*);\n/.exec(html)![1]);

  it('une ligne par patinoire en tête, avec ses matchs et ses surfaçages ; légende « Surfaçage »', () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(
      1,
      makeSimulationResult({
        id: 'sim-1',
        editionId: 1,
        matches: [
          makeMatchGenere({ numMatch: 1, patinoire: 1, equipe1Nom: 'Meudon', equipe2Nom: 'Caen' }),
          makeMatchGenere({ numMatch: 2, patinoire: 2, equipe1Ref: 'real:3', equipe2Ref: 'real:4' }),
        ],
        surfacages: [new SurfacageGenere(3, 1, 1, new Date('2026-05-23T09:27:00.000Z'), 20, 'BLOC')],
      }),
    );
    const html = new ExporterSimulationUseCase(cache).execute(1, 'sim-1');
    const planning = donnees(html).planning;

    expect(planning.slice(0, 2).map((l: { nom: string }) => l.nom)).toEqual([
      'Glace — patinoire 1',
      'Glace — patinoire 2',
    ]);
    expect(planning[0].matchs).toHaveLength(1);
    expect(planning[0].matchs[0].adversaire).toBe('Meudon – Caen');
    expect(planning[0].surfacages).toHaveLength(1);
    expect(planning[1].surfacages).toEqual([]);
    // Les équipes gardent leurs lignes, sans surfaçage.
    expect(planning.slice(2).every((l: { surfacages: unknown[] }) => l.surfacages.length === 0)).toBe(true);
    expect(html).toContain('Surfaçage');
  });

  it('sans patinoire (ancien moteur) : aucune ligne « Glace »', () => {
    const cache = new PlanningSimulationCacheService();
    cache.set(1, makeSimulationResult({ id: 'sim-1', editionId: 1 }));
    const planning = donnees(new ExporterSimulationUseCase(cache).execute(1, 'sim-1')).planning;
    expect(planning.some((l: { ref: string }) => l.ref.startsWith('glace:'))).toBe(false);
  });
});
