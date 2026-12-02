import {
  ElementEquipe,
  ResolveurNoms,
  ViolationBrute,
  cleElement,
  construireViolation,
  dateParis,
  idViolation,
  versElementPlanning,
  hhmm,
  jourDePaire,
  libelleActivite,
  libelleElement,
  messageChevauchement,
  messageDelai,
  trierViolations,
} from './violations-libelles';
import {
  makeActiviteGeneree,
  makeEquipe,
  makeJour,
  makeMatchGenere,
} from './__fixtures__/planning.fixtures';
import { GRAVITE_PAR_TYPE } from '../../domain/entities/violation-planning.entity';

/** Spec planning-violations-2 : rédaction, replis et tri des violations. */

const utc = (iso: string) => new Date(`${iso}Z`);

function match(
  overrides: Partial<Extract<ElementEquipe, { kind: 'match' }>> = {},
): ElementEquipe {
  return {
    kind: 'match',
    ref: 'real:1',
    cleMatrice: 'match',
    debut: utc('2026-05-23T10:00:00'),
    fin: utc('2026-05-23T10:27:00'),
    numMatch: 14,
    jour: 1,
    adversaireRef: 'real:2',
    patinoire: null,
    ...overrides,
  };
}

function activite(
  overrides: Partial<Extract<ElementEquipe, { kind: 'activite' }>> = {},
): ElementEquipe {
  return {
    kind: 'activite',
    ref: 'real:1',
    cleMatrice: '1',
    debut: utc('2026-05-23T09:15:00'),
    fin: utc('2026-05-23T09:47:00'),
    activiteId: 1,
    label: 'Repas',
    creneauId: 1,
    ...overrides,
  };
}

const noms = (
  extra: Partial<ConstructorParameters<typeof ResolveurNoms>[0]> = {},
) =>
  new ResolveurNoms({
    equipes: [
      makeEquipe({ ref: 'real:1', nom: 'Lyon' }),
      makeEquipe({ ref: 'real:2', nom: 'Évry' }),
    ],
    matches: [],
    activites: [],
    ...extra,
  });

describe('violations-libelles', () => {
  describe('hhmm / dateParis (heure du tournoi, quel que soit le fuseau du serveur)', () => {
    it('heure de Paris en été (UTC+2) et en hiver (UTC+1)', () => {
      expect(hhmm(utc('2026-05-23T09:15:00'))).toBe('11:15');
      expect(hhmm(utc('2026-01-10T09:15:00'))).toBe('10:15');
    });

    it('date calendaire de Paris autour de minuit UTC', () => {
      expect(dateParis(utc('2026-05-23T21:59:00'))).toBe('2026-05-23');
      expect(dateParis(utc('2026-05-23T23:30:00'))).toBe('2026-05-24');
      expect(hhmm(utc('2026-05-23T23:30:00'))).toBe('01:30');
    });
  });

  describe('ResolveurNoms (M2)', () => {
    it("nom de l'EquipeSimulation en priorité", () => {
      const r = new ResolveurNoms({
        equipes: [makeEquipe({ ref: 'real:1', nom: 'Lyon' })],
        matches: [
          makeMatchGenere({ equipe1Ref: 'real:1', equipe1Nom: 'Autre nom' }),
        ],
        activites: [],
      });
      expect(r.equipe('real:1')).toBe('Lyon');
    });

    it('placeholder : libellé porté par le match (ex. « 1er Poule A »)', () => {
      const r = new ResolveurNoms({
        equipes: [],
        matches: [
          makeMatchGenere({
            equipe1Ref: 'placeholder:groupe-12-rang-1',
            equipe1Nom: '1er Poule A',
          }),
        ],
        activites: [],
      });
      expect(r.equipe('placeholder:groupe-12-rang-1')).toBe('1er Poule A');
    });

    it('nom porté par une activité quand ni équipe ni match ne le donnent', () => {
      const r = new ResolveurNoms({
        equipes: [],
        matches: [],
        activites: [
          makeActiviteGeneree({
            equipeRef: 'libre:4',
            equipeNom: '2e Poule B',
          }),
        ],
      });
      expect(r.equipe('libre:4')).toBe('2e Poule B');
    });

    it('nom vide ou blanc ignoré ; repli sur la ref brute', () => {
      const r = new ResolveurNoms({
        equipes: [makeEquipe({ ref: 'real:9', nom: '   ' })],
        matches: [makeMatchGenere({ equipe1Ref: 'real:9', equipe1Nom: '' })],
        activites: [],
      });
      expect(r.equipe('real:9')).toBe('real:9');
      expect(r.equipe('inconnue:1')).toBe('inconnue:1');
    });

    it('un nom blanc côté équipe laisse la place au nom du match', () => {
      const r = new ResolveurNoms({
        equipes: [makeEquipe({ ref: 'real:9', nom: '' })],
        matches: [
          makeMatchGenere({ equipe2Ref: 'real:9', equipe2Nom: 'Tours' }),
        ],
        activites: [],
      });
      expect(r.equipe('real:9')).toBe('Tours');
    });

    it('groupe : nom entre guillemets français, sinon id', () => {
      const r = noms({
        nomsGroupes: new Map([
          [12, 'Poule A'],
          [13, ' '],
        ]),
      });
      expect(r.groupe(12)).toBe('« Poule A »');
      expect(r.groupe(13)).toBe('13');
      expect(r.groupe(99)).toBe('99');
      expect(noms().groupe(12)).toBe('12');
    });
  });

  describe('libelleActivite / libelleElement (M4)', () => {
    it('libellé, ou « Activité n°<id> » si absent ou vide', () => {
      expect(libelleActivite('Challenge', 2)).toBe('Challenge');
      expect(libelleActivite('', 7)).toBe('Activité n°7');
      expect(libelleActivite(null, 7)).toBe('Activité n°7');
      expect(libelleActivite(undefined, 7)).toBe('Activité n°7');
    });

    it('match : numéro et adversaire résolu, plage ou début', () => {
      expect(libelleElement(match(), noms(), 'plage')).toBe(
        'match n°14 contre Évry (12:00–12:27)',
      );
      expect(libelleElement(match(), noms(), 'debut')).toBe(
        'match n°14 contre Évry (12:00)',
      );
    });

    it('activité : libellé (casse d’origine), plage ou début', () => {
      expect(libelleElement(activite(), noms(), 'plage')).toBe(
        'Repas (11:15–11:47)',
      );
      expect(
        libelleElement(
          activite({ label: 'challenge vitesse' }),
          noms(),
          'debut',
        ),
      ).toBe('challenge vitesse (11:15)');
      expect(
        libelleElement(activite({ label: '', activiteId: 7 }), noms(), 'debut'),
      ).toBe('Activité n°7 (11:15)');
    });
  });

  describe('jourDePaire (M3)', () => {
    const jours = [
      makeJour({ numeroJour: 1, date: utc('2026-05-23T00:00:00') }),
      makeJour({ id: 2, numeroJour: 2, date: utc('2026-05-24T00:00:00') }),
    ];

    it('jour du match de la paire, quel que soit son rang', () => {
      expect(jourDePaire(activite(), match({ jour: 2 }), jours)).toBe(2);
      expect(jourDePaire(match({ jour: 3 }), activite(), [])).toBe(3);
    });

    it('deux activités : jour dont la date est la date de Paris du premier élément', () => {
      expect(jourDePaire(activite(), activite(), jours)).toBe(1);
      // 23:30 UTC le 23 = 01:30 à Paris le 24 → J2.
      const tard = activite({
        debut: utc('2026-05-23T23:30:00'),
        fin: utc('2026-05-23T23:50:00'),
      });
      expect(jourDePaire(tard, activite(), jours)).toBe(2);
    });

    it('deux activités sans jour correspondant : null', () => {
      expect(jourDePaire(activite(), activite(), [])).toBeNull();
      expect(
        jourDePaire(
          activite({ debut: utc('2026-06-01T10:00:00') }),
          activite(),
          jours,
        ),
      ).toBeNull();
    });
  });

  describe('messageDelai / messageChevauchement (M4, M6)', () => {
    it('délai : format exact et manque calculé', () => {
      expect(
        messageDelai({
          equipe: 'Lyon',
          jour: 1,
          precedent: 'Repas (11:15–11:47)',
          suivant: 'match n°14 contre Évry (12:00)',
          ecartMin: 13,
          exigeMin: 45,
        }),
      ).toBe(
        "Lyon — J1 : Repas (11:15–11:47) puis match n°14 contre Évry (12:00) : 13 min d'écart, 45 min exigées (il manque 32 min)",
      );
    });

    it('chevauchement : format exact', () => {
      expect(
        messageChevauchement({
          equipe: 'Évry',
          jour: 1,
          precedent: 'match n°9 contre Lyon (10:00–10:40)',
          suivant: 'Challenge (10:36–11:06)',
          dureeMin: 4,
        }),
      ).toBe(
        'Évry — J1 : match n°9 contre Lyon (10:00–10:40) chevauche Challenge (10:36–11:06) de 4 min',
      );
    });

    it('jour inconnu : segment « — J<n> » omis', () => {
      expect(
        messageChevauchement({
          equipe: 'Évry',
          jour: null,
          precedent: 'A (1)',
          suivant: 'B (2)',
          dureeMin: 1,
        }),
      ).toBe('Évry : A (1) chevauche B (2) de 1 min');
      expect(
        messageDelai({
          equipe: 'Lyon',
          jour: null,
          precedent: 'A',
          suivant: 'B',
          ecartMin: 0,
          exigeMin: 5,
        }),
      ).toBe(
        "Lyon : A puis B : 0 min d'écart, 5 min exigées (il manque 5 min)",
      );
    });

    it('marqueurs stables pour les tests (M6) : « min exigées (il manque » et « chevauche »', () => {
      const d = messageDelai({
        equipe: 'X',
        jour: 1,
        precedent: 'A',
        suivant: 'B',
        ecartMin: 1,
        exigeMin: 2,
      });
      const c = messageChevauchement({
        equipe: 'X',
        jour: 1,
        precedent: 'A',
        suivant: 'B',
        dureeMin: 3,
      });
      expect(d).toContain(' min exigées (il manque ');
      expect(c).toContain(' chevauche ');
      expect(c).toMatch(/ de 3 min$/);
    });
  });

  describe('trierViolations (M5, sur ViolationPlanning — violations 3/5, S2)', () => {
    const v = (
      message: string,
      o: {
        rang?: 0 | 1;
        jour?: number | null;
        debutMs?: number | null;
        equipe?: string | null;
        id?: string;
      } = {},
    ): ViolationBrute => ({
      violation: construireViolation({
        type: 'DELAI',
        jour: o.jour === undefined ? 1 : o.jour,
        equipe:
          o.equipe == null ? null : { ref: `ref:${o.equipe}`, nom: o.equipe },
        elements: [],
        message,
        suffixeId: o.id ?? message,
      }),
      rang: o.rang ?? 1,
      debutMs: o.debutMs === undefined ? 0 : o.debutMs,
    });
    const messages = (l: ViolationBrute[]) =>
      trierViolations(l).map((x) => x.message);

    it('renvoie les ViolationPlanning, sans les clés de tri', () => {
      const [premier] = trierViolations([v('a')]);
      expect(premier.message).toBe('a');
      expect(premier).not.toHaveProperty('rang');
      expect(premier).not.toHaveProperty('debutMs');
    });

    it('violations globales (rang 0) en tête', () => {
      expect(
        messages([
          v('b', { jour: 1 }),
          v('fictives', { rang: 0, jour: null, debutMs: null }),
        ]),
      ).toEqual(['fictives', 'b']);
    });

    it('par jour, puis heure de début ; null en dernier', () => {
      expect(
        messages([
          v('sans jour', { jour: null }),
          v('J2 8h', { jour: 2, debutMs: 8 }),
          v('J1 sans heure', { jour: 1, debutMs: null }),
          v('J1 9h', { jour: 1, debutMs: 9 }),
          v('J1 8h', { jour: 1, debutMs: 8 }),
        ]),
      ).toEqual(['J1 8h', 'J1 9h', 'J1 sans heure', 'J2 8h', 'sans jour']);
    });

    it("à égalité : nom d'équipe en ordre français (accents), sans équipe en dernier", () => {
      expect(
        messages([
          v('z', { equipe: 'Zurich' }),
          v('sans', { equipe: null }),
          v('é', { equipe: 'Évry' }),
          v('e', { equipe: 'Eaubonne' }),
        ]),
      ).toEqual(['e', 'é', 'z', 'sans']);
    });

    it('à égalité complète : ordre du message, déterministe et sans muter l’entrée', () => {
      const entree = [v('b'), v('a')];
      expect(messages(entree)).toEqual(['a', 'b']);
      expect(entree.map((x) => x.violation.message)).toEqual(['b', 'a']);
    });

    it('homonymes de même texte (S6) : départagés par id, ordre déterministe', () => {
      const a = v('même', { equipe: 'Lyon', id: 'b' });
      const b = v('même', { equipe: 'Lyon', id: 'a' });
      const ids1 = trierViolations([a, b]).map((x) => x.id);
      const ids2 = trierViolations([b, a]).map((x) => x.id);
      expect(ids1).toEqual(ids2);
      expect(ids1).toHaveLength(2);
    });
  });

  describe('cleElement / idViolation / versElementPlanning (violations 3/5, S3, S5)', () => {
    const debut = utc('2026-05-23T10:00:00');
    const fin = utc('2026-05-23T10:27:00');

    // Exemple figé, identique au test front (utils/__tests__/violationsPlanning.test.ts).
    it('clés figées : match, activité, surfaçage', () => {
      expect(
        cleElement({ kind: 'match', numMatch: 14, debut, fin, patinoire: 1 }),
      ).toBe('m:14');
      expect(
        cleElement({
          kind: 'activite',
          activiteId: 2,
          label: 'Repas',
          creneauId: 31,
          equipeRef: 'real:1',
          debut,
          fin,
        }),
      ).toBe('a:31:real:1');
      expect(
        cleElement({ kind: 'surfacage', jour: 1, patinoire: 2, debut, fin }),
      ).toBe('s:1:2:2026-05-23T10:00:00.000Z');
    });

    it('idViolation : type, équipe (ou -), clés jointes par +, suffixe facultatif', () => {
      const m = { kind: 'match' as const, numMatch: 14, debut, fin, patinoire: null };
      const s = { kind: 'surfacage' as const, jour: 1, patinoire: 2, debut, fin };
      expect(idViolation('DELAI', 'real:1', [m, s])).toBe(
        'DELAI:real:1:m:14+s:1:2:2026-05-23T10:00:00.000Z',
      );
      expect(idViolation('HORS_HORAIRES', null, [m], 'fin')).toBe(
        'HORS_HORAIRES:-:m:14:fin',
      );
      expect(idViolation('EQUIPES_FICTIVES', null, [])).toBe(
        'EQUIPES_FICTIVES:-:',
      );
    });

    it('versElementPlanning : match (patinoire) et activité (creneauId, equipeRef)', () => {
      expect(versElementPlanning(match({ patinoire: 2 }))).toEqual({
        kind: 'match',
        numMatch: 14,
        debut: utc('2026-05-23T10:00:00'),
        fin: utc('2026-05-23T10:27:00'),
        patinoire: 2,
      });
      expect(
        versElementPlanning(activite({ ref: 'real:7', creneauId: 31 })),
      ).toEqual({
        kind: 'activite',
        activiteId: 1,
        label: 'Repas',
        creneauId: 31,
        equipeRef: 'real:7',
        debut: utc('2026-05-23T09:15:00'),
        fin: utc('2026-05-23T09:47:00'),
      });
    });

    it('construireViolation : gravité déduite du type, durées null par défaut', () => {
      const delai = construireViolation({
        type: 'DELAI',
        jour: 1,
        equipe: null,
        elements: [],
        message: 'x',
      });
      expect(delai.gravite).toBe('avertissement');
      expect([delai.exigeMin, delai.constateMin, delai.manqueMin]).toEqual([
        null,
        null,
        null,
      ]);
      for (const type of ['CHEVAUCHEMENT', 'PATINOIRE', 'DEPENDANCE', 'EQUIPES_FICTIVES'] as const) {
        expect(GRAVITE_PAR_TYPE[type]).toBe('bloquante');
      }
      expect(GRAVITE_PAR_TYPE.HORS_HORAIRES).toBe('avertissement');
    });
  });
});
