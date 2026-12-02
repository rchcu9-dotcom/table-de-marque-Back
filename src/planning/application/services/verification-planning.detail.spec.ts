import {
  VerificationInput,
  VerificationPlanningService,
} from './verification-planning.service';
import { makeEquipe } from './__fixtures__/planning.fixtures';
import {
  act,
  exempleSpec,
  m,
  paris,
} from './__fixtures__/violations-exemple.fixtures';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import { ViolationPlanning } from '../../domain/entities/violation-planning.entity';

/**
 * Spec planning-violations-3 — violations structurées (critère 1, S3 à S6).
 * Fixture des 4 violations de la feature 2 : `violations-exemple.fixtures.ts`.
 */

describe('VerificationPlanningService.verifierDetail (violations 3/5)', () => {
  const service = new VerificationPlanningService();

  /** `verifier()` est dérivé de `verifierDetail()` : même ordre, même texte. */
  const verifierCoherent = (input: VerificationInput): ViolationPlanning[] => {
    const detail = service.verifierDetail(input);
    expect(detail.map((v) => v.message)).toEqual(service.verifier(input));
    return detail;
  };

  describe("critère 1 — les 4 violations de l'exemple", () => {
    it('2 CHEVAUCHEMENT (bloquante) puis 2 DELAI (avertissement), message === verifier()[i]', () => {
      const detail = verifierCoherent(exempleSpec());
      expect(detail.map((v) => [v.type, v.gravite])).toEqual([
        ['CHEVAUCHEMENT', 'bloquante'],
        ['CHEVAUCHEMENT', 'bloquante'],
        ['DELAI', 'avertissement'],
        ['DELAI', 'avertissement'],
      ]);
    });

    it('éléments exacts (ordre chronologique, creneauId et equipeRef), durées S4 et ids S5', () => {
      const detail = verifierCoherent(exempleSpec());
      expect(detail).toEqual([
        {
          id: 'CHEVAUCHEMENT:ref:10:m:5+a:1:ref:10',
          type: 'CHEVAUCHEMENT',
          gravite: 'bloquante',
          jour: 1,
          equipe: { ref: 'ref:10', nom: 'Neuilly' },
          elements: [
            {
              kind: 'match',
              numMatch: 5,
              debut: paris('09:00'),
              fin: paris('09:40'),
              patinoire: null,
            },
            {
              kind: 'activite',
              activiteId: 1,
              label: 'Repas',
              creneauId: 1,
              equipeRef: 'ref:10',
              debut: paris('09:27'),
              fin: paris('10:07'),
            },
          ],
          exigeMin: null,
          constateMin: 13,
          manqueMin: 13,
          message:
            'Neuilly — J1 : match n°5 contre Brest (09:00–09:40) chevauche Repas (09:27–10:07) de 13 min',
        },
        {
          id: 'CHEVAUCHEMENT:ref:20:m:9+a:2:ref:20',
          type: 'CHEVAUCHEMENT',
          gravite: 'bloquante',
          jour: 1,
          equipe: { ref: 'ref:20', nom: 'Évry' },
          elements: [
            {
              kind: 'match',
              numMatch: 9,
              debut: paris('10:00'),
              fin: paris('10:40'),
              patinoire: null,
            },
            {
              kind: 'activite',
              activiteId: 2,
              label: 'Challenge',
              creneauId: 2,
              equipeRef: 'ref:20',
              debut: paris('10:36'),
              fin: paris('11:06'),
            },
          ],
          exigeMin: null,
          constateMin: 4,
          manqueMin: 4,
          message:
            'Évry — J1 : match n°9 contre Dijon (10:00–10:40) chevauche Challenge (10:36–11:06) de 4 min',
        },
        {
          id: 'DELAI:ref:11:a:3:ref:11+m:14',
          type: 'DELAI',
          gravite: 'avertissement',
          jour: 1,
          equipe: { ref: 'ref:11', nom: 'Lyon' },
          elements: [
            {
              kind: 'activite',
              activiteId: 1,
              label: 'Repas',
              creneauId: 3,
              equipeRef: 'ref:11',
              debut: paris('11:15'),
              fin: paris('11:47'),
            },
            {
              kind: 'match',
              numMatch: 14,
              debut: paris('12:00'),
              fin: paris('12:27'),
              patinoire: null,
            },
          ],
          exigeMin: 45,
          constateMin: 13,
          manqueMin: 32,
          message:
            "Lyon — J1 : Repas (11:15–11:47) puis match n°14 contre Cergy (12:00) : 13 min d'écart, 45 min exigées (il manque 32 min)",
        },
        {
          id: 'DELAI:ref:1:a:4:ref:1+m:20',
          type: 'DELAI',
          gravite: 'avertissement',
          jour: 1,
          equipe: { ref: 'ref:1', nom: 'Meudon' },
          elements: [
            {
              kind: 'activite',
              activiteId: 2,
              label: 'Challenge',
              creneauId: 4,
              equipeRef: 'ref:1',
              debut: paris('13:00'),
              fin: paris('13:29'),
            },
            {
              kind: 'match',
              numMatch: 20,
              debut: paris('14:00'),
              fin: paris('14:27'),
              patinoire: null,
            },
          ],
          exigeMin: 60,
          constateMin: 31,
          manqueMin: 29,
          message:
            "Meudon — J1 : Challenge (13:00–13:29) puis match n°20 contre Tours (14:00) : 31 min d'écart, 60 min exigées (il manque 29 min)",
        },
      ]);
    });

    it("ids stables : indépendants de l'ordre des données d'entrée", () => {
      const input = exempleSpec();
      const ids = service.verifierDetail(input).map((v) => v.id);
      expect(
        service
          .verifierDetail({
            ...input,
            matches: [...input.matches].reverse(),
            activites: [...input.activites].reverse(),
          })
          .map((v) => v.id),
      ).toEqual(ids);
    });

    it('sérialisation JSON : dates des éléments en ISO', () => {
      const [premier] = JSON.parse(
        JSON.stringify(service.verifierDetail(exempleSpec())),
      ) as { elements: { debut: string }[] }[];
      expect(premier.elements[0].debut).toBe('2026-05-23T07:00:00.000Z');
    });
  });

  describe('HORS_HORAIRES (avertissement, 1 élément, minutes hors plage)', () => {
    it('début avant la journée : suffixe :debut', () => {
      const [v] = verifierCoherent({
        ...exempleSpec(),
        activites: [],
        matches: [m(3, 'ref:1', 'ref:20', paris('07:30'))],
      });
      expect(v).toMatchObject({
        id: 'HORS_HORAIRES:-:m:3:debut',
        type: 'HORS_HORAIRES',
        gravite: 'avertissement',
        jour: 1,
        equipe: null,
        exigeMin: null,
        constateMin: null,
        manqueMin: 30,
      });
      expect(v.elements).toEqual([
        {
          kind: 'match',
          numMatch: 3,
          debut: paris('07:30'),
          fin: paris('07:57'),
          patinoire: null,
        },
      ]);
    });

    it('fin après la journée : suffixe :fin ; les deux sur un même match = deux violations', () => {
      const fin = verifierCoherent({
        ...exempleSpec(),
        activites: [],
        matches: [
          m(40, 'ref:31', 'ref:32', paris('21:53', '2026-05-24'), 27, {
            jour: 2,
          }),
        ],
      });
      expect(fin).toHaveLength(1);
      expect(fin[0]).toMatchObject({
        id: 'HORS_HORAIRES:-:m:40:fin',
        jour: 2,
        manqueMin: 20,
      });

      const lesDeux = verifierCoherent({
        ...exempleSpec(),
        activites: [],
        matches: [m(41, 'ref:31', 'ref:32', paris('07:00'), 15 * 60 + 10)],
      });
      expect(lesDeux.map((v) => v.id)).toEqual(
        expect.arrayContaining([
          'HORS_HORAIRES:-:m:41:debut',
          'HORS_HORAIRES:-:m:41:fin',
        ]),
      );
      expect(lesDeux).toHaveLength(2);
    });
  });

  describe('PATINOIRE (bloquante)', () => {
    it('patinoire connue : [surfaçage, match] chronologiques, durée du chevauchement', () => {
      const [v] = verifierCoherent({
        ...exempleSpec(),
        activites: [],
        matches: [
          m(6, 'ref:1', 'ref:20', paris('11:10'), 27, { patinoire: 1 }),
        ],
        surfacages: [new SurfacageGenere(5, 1, 1, paris('11:00'), 20, 'BLOC')],
      });
      expect(v).toEqual({
        id: `PATINOIRE:-:s:1:1:${paris('11:00').toISOString()}+m:6`,
        type: 'PATINOIRE',
        gravite: 'bloquante',
        jour: 1,
        equipe: null,
        elements: [
          {
            kind: 'surfacage',
            jour: 1,
            patinoire: 1,
            debut: paris('11:00'),
            fin: paris('11:20'),
          },
          {
            kind: 'match',
            numMatch: 6,
            debut: paris('11:10'),
            fin: paris('11:37'),
            patinoire: 1,
          },
        ],
        exigeMin: null,
        constateMin: 10,
        manqueMin: 10,
        message:
          'Jour 1, patinoire 1 : match n°6 chevauche surfaçage de 11:00 (10 min)',
      });
    });

    it('départs identiques : tous les matchs (n ≥ 2), patinoires / matchs / excédent', () => {
      const [v] = verifierCoherent({
        ...exempleSpec(),
        activites: [],
        nbPatinoires: 1,
        matches: [
          m(3, 'ref:31', 'ref:32', paris('10:00')),
          m(2, 'ref:10', 'ref:11', paris('10:00')),
          m(1, 'ref:1', 'ref:20', paris('10:00')),
        ],
      });
      expect(v).toMatchObject({
        id: 'PATINOIRE:-:m:1+m:2+m:3',
        type: 'PATINOIRE',
        gravite: 'bloquante',
        jour: 1,
        equipe: null,
        exigeMin: 1,
        constateMin: 3,
        manqueMin: 2,
        message: 'Jour 1 : 3 matchs simultanés pour 1 patinoire(s) disponible(s)',
      });
      expect(
        v.elements.map((e) => (e.kind === 'match' ? e.numMatch : null)),
      ).toEqual([1, 2, 3]);
    });
  });

  describe('DEPENDANCE (bloquante, 2 éléments)', () => {
    const dependance = (debutCible: string): VerificationInput => ({
      ...exempleSpec(),
      activites: [],
      matches: [
        m(1, 'ref:1', 'ref:20', paris('10:00'), 27, { groupeId: 12 }),
        m(
          2,
          'placeholder:groupe-12-rang-1',
          'placeholder:groupe-12-rang-2',
          paris(debutCible),
          27,
          { groupeId: 20, equipe1Nom: '1er Poule A', equipe2Nom: '2e Poule A' },
        ),
      ],
      delaiClotureClassementMin: 30,
      groupesPoule: new Set([12]),
      nomsGroupes: new Map([[12, 'Poule A']]),
    });

    it('[dernier match source, match] ; délai, écart, minutes avant la clôture', () => {
      const [v] = verifierCoherent(dependance('10:40'));
      expect(v).toMatchObject({
        id: 'DEPENDANCE:-:m:1+m:2',
        type: 'DEPENDANCE',
        gravite: 'bloquante',
        jour: 1,
        equipe: null,
        exigeMin: 30,
        constateMin: 13,
        manqueMin: 17,
      });
      expect(
        v.elements.map((e) => (e.kind === 'match' ? e.numMatch : null)),
      ).toEqual([1, 2]);
    });

    it('écart négatif quand le match commence avant la fin de la source', () => {
      const [v] = verifierCoherent(dependance('10:20'));
      expect(v.constateMin).toBe(-7);
      expect(v.manqueMin).toBe(37);
    });

    it('vue par les deux placeholders du match : une seule violation (même id, S6)', () => {
      expect(verifierCoherent(dependance('10:40'))).toHaveLength(1);
    });
  });

  describe('EQUIPES_FICTIVES (bloquante, sans élément, en tête)', () => {
    it('id fixe, nombre d’équipes fictives en constateMin', () => {
      const input = exempleSpec();
      const detail = verifierCoherent({
        ...input,
        equipes: [
          ...input.equipes,
          makeEquipe({ ref: 'fictive:1', nom: 'F1', fictive: true, equipeId: null }),
          makeEquipe({ ref: 'fictive:2', nom: 'F2', fictive: true, equipeId: null }),
        ],
      });
      expect(detail[0]).toEqual({
        id: 'EQUIPES_FICTIVES',
        type: 'EQUIPES_FICTIVES',
        gravite: 'bloquante',
        jour: null,
        equipe: null,
        elements: [],
        exigeMin: null,
        constateMin: 2,
        manqueMin: null,
        message:
          '2 équipe(s) fictive(s) présente(s) dans le planning — confirmation bloquée sauf contournement explicite',
      });
      expect(detail).toHaveLength(5);
    });
  });

  describe('dédoublonnage par id (S6)', () => {
    it('homonymes : deux violations, deux ids, même message', () => {
      const equipes = [
        makeEquipe({ ref: 'ref:1', nom: 'Lyon', equipeId: null }),
        makeEquipe({ ref: 'ref:2', nom: 'Lyon', equipeId: null }),
      ];
      const activites = equipes.flatMap((e, i) => [
        act(10 * i + 1, e.ref, 1, 'Repas', paris('12:00'), paris('12:40')),
        act(10 * i + 2, e.ref, 2, 'Challenge', paris('12:30'), paris('13:00')),
      ]);
      const detail = verifierCoherent({
        ...exempleSpec(),
        equipes,
        matches: [],
        activites,
      });
      expect(detail.map((v) => v.id).sort()).toEqual([
        'CHEVAUCHEMENT:ref:1:a:1:ref:1+a:2:ref:1',
        'CHEVAUCHEMENT:ref:2:a:11:ref:2+a:12:ref:2',
      ]);
      expect(new Set(detail.map((v) => v.message)).size).toBe(1);
    });

    it('ids uniques dans une même vérification', () => {
      const detail = service.verifierDetail(exempleSpec());
      expect(new Set(detail.map((v) => v.id)).size).toBe(detail.length);
    });
  });

  it('aucune violation : tableau vide', () => {
    expect(
      service.verifierDetail({ ...exempleSpec(), matches: [], activites: [] }),
    ).toEqual([]);
  });
});
