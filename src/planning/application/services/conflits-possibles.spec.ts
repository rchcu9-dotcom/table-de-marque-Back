import {
  conflitsPossibles,
  estRefConnue,
  groupesAtteignablesDepuisLiens,
  groupesAtteignablesDepuisMatchs,
} from './conflits-possibles';
import { VerificationPlanningService } from './verification-planning.service';
import {
  makeActiviteGeneree,
  makeEquipe,
  makeJour,
  makeMatchGenere,
} from './__fixtures__/planning.fixtures';

/**
 * Conflits possibles selon classement (spec planning-repas-j2-conflits-phases-finales R1,
 * passe UX 2026-12-06 lot B). Heures Paris = UTC+2.
 */
const paris = (hhmm: string) => new Date(`2026-05-24T${hhmm}:00+02:00`);
const tri = (m: Map<number, Set<number>>) =>
  [...m.entries()]
    .map(([k, v]) => [k, [...v].sort((a, b) => a - b)] as const)
    .sort((a, b) => a[0] - b[0]);

describe('estRefConnue', () => {
  it.each([
    ['real:1', true],
    ['ref:10', true],
    ['libre:Paris', true],
    ['placeholder:groupe-1-rang-2', false],
    ['placeholder:1er Poule A', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%p → %p', (ref, attendu) => {
    expect(estRefConnue(ref)).toBe(attendu);
  });
});

describe('groupesAtteignablesDepuisLiens', () => {
  it('fermeture transitive, groupe source exclu, liens sans cible ignorés', () => {
    const out = groupesAtteignablesDepuisLiens([
      { groupeSourceId: 1, groupeCibleId: 3 },
      { groupeSourceId: 2, groupeCibleId: 3 },
      { groupeSourceId: 3, groupeCibleId: 5 },
      { groupeSourceId: 5, groupeCibleId: null },
      { groupeSourceId: 4, groupeCibleId: 4 },
    ]);
    expect(tri(out)).toEqual([
      [1, [3, 5]],
      [2, [3, 5]],
      [3, [5]],
    ]);
  });

  it('cycle : termine, sans le groupe de départ', () => {
    const out = groupesAtteignablesDepuisLiens([
      { groupeSourceId: 1, groupeCibleId: 2 },
      { groupeSourceId: 2, groupeCibleId: 1 },
    ]);
    expect(tri(out)).toEqual([
      [1, [2]],
      [2, [1]],
    ]);
  });

  it('aucun lien → map vide', () => {
    expect(groupesAtteignablesDepuisLiens([]).size).toBe(0);
  });
});

describe('groupesAtteignablesDepuisMatchs', () => {
  it('déduit les arêtes des placeholders groupe-{G}-rang-{N}', () => {
    const out = groupesAtteignablesDepuisMatchs([
      makeMatchGenere({ numMatch: 1, groupeId: 1 }),
      makeMatchGenere({
        numMatch: 101,
        groupeId: 3,
        equipe1Ref: 'placeholder:groupe-1-rang-1',
        equipe2Ref: 'placeholder:groupe-2-rang-2',
      }),
      makeMatchGenere({
        numMatch: 110,
        groupeId: 5,
        equipe1Ref: 'placeholder:groupe-3-rang-1',
        equipe2Ref: 'placeholder:groupe-3-rang-2',
      }),
      // Sans groupeId : ignoré.
      makeMatchGenere({
        numMatch: 120,
        equipe1Ref: 'placeholder:groupe-1-rang-3',
      }),
    ]);
    expect(tri(out)).toEqual([
      [1, [3, 5]],
      [2, [3, 5]],
      [3, [5]],
    ]);
  });
});

describe('conflitsPossibles', () => {
  // Poule A = groupe 1 (real:1 et real:2), poule B = groupe 2 (real:7).
  const poules = [
    makeMatchGenere({
      numMatch: 1,
      groupeId: 1,
      equipe1Ref: 'real:1',
      equipe2Ref: 'real:2',
      dateHeure: paris('09:00'),
    }),
    makeMatchGenere({
      numMatch: 2,
      groupeId: 2,
      equipe1Ref: 'real:7',
      equipe2Ref: 'real:8',
      dateHeure: paris('09:30'),
    }),
  ];
  const demi = (num: number, heure: string, groupeId: number | null = 3) =>
    makeMatchGenere({
      numMatch: num,
      groupeId,
      equipe1Ref: 'placeholder:groupe-1-rang-1',
      equipe2Ref: 'placeholder:groupe-2-rang-2',
      dateHeure: paris(heure),
      dureeMin: 33,
    });
  const repas = (heure: string, fin: string, equipeRef = 'real:1') =>
    makeActiviteGeneree({
      creneauId: 1,
      equipeRef,
      debut: paris(heure),
      fin: paris(fin),
    });
  const atteignables = groupesAtteignablesDepuisLiens([
    { groupeSourceId: 1, groupeCibleId: 3 },
  ]);

  it('équipe de poule A, repas pendant une demi alimentée par A → un conflit', () => {
    const d = demi(101, '11:02');
    const out = conflitsPossibles(
      [...poules, d],
      [repas('11:20', '12:00')],
      atteignables,
    );
    expect(out).toHaveLength(1);
    expect(out[0].matchs).toEqual([d]);
    // 11:20 → 11:35 (fin de la demi) = 15 min.
    expect(out[0].recouvrementMaxMin).toBe(15);
  });

  it('groupe non atteignable depuis la poule de l’équipe → rien', () => {
    // real:7 joue en groupe 2, qui n'alimente pas le groupe 3 ici.
    const out = conflitsPossibles(
      [...poules, demi(101, '11:02')],
      [repas('11:20', '12:00', 'real:7')],
      atteignables,
    );
    expect(out).toEqual([]);
  });

  it('créneau rattaché à une place (placeholder) → rien', () => {
    const out = conflitsPossibles(
      [...poules, demi(101, '11:02')],
      [repas('11:20', '12:00', 'placeholder:groupe-1-rang-1')],
      atteignables,
    );
    expect(out).toEqual([]);
  });

  it('match où l’équipe figure déjà en clair → exclu (déjà un CHEVAUCHEMENT)', () => {
    const clair = makeMatchGenere({
      numMatch: 101,
      groupeId: 3,
      equipe1Ref: 'real:1',
      equipe2Ref: 'placeholder:groupe-2-rang-2',
      dateHeure: paris('11:02'),
      dureeMin: 33,
    });
    expect(
      conflitsPossibles(
        [...poules, clair],
        [repas('11:20', '12:00')],
        atteignables,
      ),
    ).toEqual([]);
  });

  it('match à deux équipes connues → pas « en attente », rien', () => {
    const connu = makeMatchGenere({
      numMatch: 101,
      groupeId: 3,
      equipe1Ref: 'real:3',
      equipe2Ref: 'real:4',
      dateHeure: paris('11:02'),
      dureeMin: 33,
    });
    expect(
      conflitsPossibles(
        [...poules, connu],
        [repas('11:20', '12:00')],
        atteignables,
      ),
    ).toEqual([]);
  });

  it('matchs sans groupeId (archive 2026, ancien moteur) → rien', () => {
    const sansGroupe = [
      makeMatchGenere({ numMatch: 1, equipe1Ref: 'real:1' }),
      demi(101, '11:02', null),
    ];
    expect(
      conflitsPossibles(sansGroupe, [repas('11:20', '12:00')], atteignables),
    ).toEqual([]);
  });

  it('créneau sans recouvrement (bord à bord) → rien', () => {
    // Demi 11:02–11:35, repas 11:35–12:15.
    expect(
      conflitsPossibles(
        [...poules, demi(101, '11:02')],
        [repas('11:35', '12:15')],
        atteignables,
      ),
    ).toEqual([]);
  });

  it('un créneau sur deux matchs → un seul conflit, matchs triés, recouvrement max', () => {
    const d2 = demi(102, '11:35');
    const d1 = demi(101, '11:02');
    const out = conflitsPossibles(
      [...poules, d2, d1],
      [repas('11:20', '12:00')],
      atteignables,
    );
    expect(out).toHaveLength(1);
    expect(out[0].matchs.map((m) => m.numMatch)).toEqual([101, 102]);
    // 11:35 → 12:00 = 25 min sur la demi 2 (contre 15 sur la demi 1).
    expect(out[0].recouvrementMaxMin).toBe(25);
  });

  it('atteignabilité transitive : poule A → demi (3) → finale (5)', () => {
    const finale = makeMatchGenere({
      numMatch: 110,
      groupeId: 5,
      equipe1Ref: 'placeholder:groupe-3-rang-1',
      equipe2Ref: 'placeholder:groupe-3-rang-2',
      dateHeure: paris('15:00'),
      dureeMin: 33,
    });
    const out = conflitsPossibles(
      [...poules, demi(101, '11:02'), finale],
      [repas('15:10', '15:50')],
      groupesAtteignablesDepuisLiens([
        { groupeSourceId: 1, groupeCibleId: 3 },
        { groupeSourceId: 3, groupeCibleId: 5 },
      ]),
    );
    expect(out.map((c) => c.matchs.map((m) => m.numMatch))).toEqual([[110]]);
  });
});

describe('VerificationPlanningService — CONFLIT_POSSIBLE', () => {
  const service = new VerificationPlanningService();
  const jour = makeJour({
    id: 2,
    numeroJour: 2,
    date: new Date('2026-05-24T00:00:00.000Z'),
    heureDebut: new Date('2026-05-24T06:00:00.000Z'),
    heureFin: new Date('2026-05-24T18:00:00.000Z'),
  });
  const matches = [
    makeMatchGenere({
      numMatch: 1,
      jour: 2,
      groupeId: 1,
      equipe1Ref: 'real:1',
      equipe1Nom: 'Champigny',
      equipe2Ref: 'real:2',
      equipe2Nom: 'Rennes',
      dateHeure: paris('08:00'),
    }),
    makeMatchGenere({
      numMatch: 113,
      jour: 2,
      groupeId: 3,
      equipe1Ref: 'placeholder:groupe-1-rang-3',
      equipe1Nom: '3e Poule A',
      equipe2Ref: 'placeholder:groupe-1-rang-4',
      equipe2Nom: '4e Poule A',
      dateHeure: paris('12:28'),
      dureeMin: 33,
    }),
    makeMatchGenere({
      numMatch: 114,
      jour: 2,
      groupeId: 3,
      equipe1Ref: 'placeholder:groupe-1-rang-5',
      equipe1Nom: '5e Poule A',
      equipe2Ref: 'placeholder:groupe-1-rang-6',
      equipe2Nom: '6e Poule A',
      dateHeure: paris('13:01'),
      dureeMin: 33,
    }),
  ];
  const activite = makeActiviteGeneree({
    creneauId: 42,
    activiteId: 10,
    activiteLabel: 'Repas',
    equipeRef: 'real:1',
    equipeNom: 'Champigny',
    debut: paris('12:40'),
    fin: paris('13:20'),
  });
  const input = (groupesAtteignables?: Map<number, Set<number>>) => ({
    matches,
    activites: [activite],
    jours: [jour],
    delaiMinActivite: null,
    nbPatinoires: 1,
    equipes: [makeEquipe({ ref: 'real:1', nom: 'Champigny' })],
    groupesAtteignables,
  });

  it('avertissement structuré : activité puis matchs, recouvrement max, id stable', () => {
    const atteignables = groupesAtteignablesDepuisLiens([
      { groupeSourceId: 1, groupeCibleId: 3 },
    ]);
    const detail = service
      .verifierDetail(input(atteignables))
      .filter((v) => v.type === 'CONFLIT_POSSIBLE');
    expect(detail).toHaveLength(1);
    const v = detail[0];
    expect(v.gravite).toBe('avertissement');
    expect(v.jour).toBe(2);
    expect(v.equipe).toEqual({ ref: 'real:1', nom: 'Champigny' });
    expect(v.elements.map((e) => e.kind)).toEqual([
      'activite',
      'match',
      'match',
    ]);
    // 12:40–13:20 sur 12:28–13:01 (21 min) et 13:01–13:34 (19 min).
    expect(v.constateMin).toBe(21);
    expect(v.message).toBe(
      'Champigny — J2 : Repas (12:40–13:20) peut tomber pendant un match selon le classement : match n°113 (12:28), match n°114 (13:01)',
    );
    // Id stable d'un appel à l'autre.
    const encore = service
      .verifierDetail(input(atteignables))
      .find((x) => x.type === 'CONFLIT_POSSIBLE');
    expect(encore?.id).toBe(v.id);
    expect(v.id.startsWith('CONFLIT_POSSIBLE:')).toBe(true);
  });

  it('simulation (groupesAtteignables absent) : déduit des placeholders groupe-1-rang-N', () => {
    expect(
      service
        .verifierDetail(input())
        .filter((v) => v.type === 'CONFLIT_POSSIBLE'),
    ).toHaveLength(1);
  });

  it('graphe vide (aucun lien) → aucun CONFLIT_POSSIBLE', () => {
    expect(
      service
        .verifierDetail(input(new Map()))
        .some((v) => v.type === 'CONFLIT_POSSIBLE'),
    ).toBe(false);
  });

  it('ne bloque pas : aucune violation bloquante produite par ce cas', () => {
    const atteignables = groupesAtteignablesDepuisLiens([
      { groupeSourceId: 1, groupeCibleId: 3 },
    ]);
    expect(
      service
        .verifierDetail(input(atteignables))
        .filter((v) => v.gravite === 'bloquante')
        .map((v) => v.type),
    ).not.toContain('CONFLIT_POSSIBLE');
  });
});
