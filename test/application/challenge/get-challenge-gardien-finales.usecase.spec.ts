import { GetChallengeGardienFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-gardien-finales.usecase';
import { GetChallengeMitrailletteUseCase } from '@/application/challenge/use-cases/get-challenge-mitraillette.usecase';
import type { EtatFinalesVitesse } from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import type { ChallengeGardienJ3Player } from '@/domain/challenge/repositories/challenge-gardien-j3.repository';
import type { EtatMitraillettePublic } from '@/domain/challenge/repositories/challenge-mitraillette.reader';
import {
  FINALES_GARDIENS,
  composerQuarts,
  qualifierJ1,
  type CandidatJ1,
  type ResultatCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import type { EtatMitraillette } from '@/domain/challenge/services/mitraillette';
import { Match } from '@/domain/match/entities/match.entity';
import type { MatchRepository } from '@/domain/match/repositories/match.repository';
import { InMemoryChallengeFinalesVitesseReader } from '@/infrastructure/persistence/memory/in-memory-challenge-finales-vitesse.reader';
import { InMemoryChallengeMitrailletteReader } from '@/infrastructure/persistence/memory/in-memory-challenge-mitraillette.reader';

// docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.md — lecture publique (Arch A4, A5).

const match = (id: string, date: string, jour: 'J1' | 'J2') =>
  new Match(id, new Date(date), 'A', 'B', 'planned', null, null, null, null, null, null, '5v5', 'GG', null, jour);
const matchs = {
  findAll: () => Promise.resolve([match('1', '2027-05-22T07:00:00Z', 'J1'), match('2', '2027-05-23T07:00:00Z', 'J2')]),
} as unknown as MatchRepository;
const AGENDA = [
  { debut: new Date('2027-05-22T09:00:00Z'), activiteLabel: 'Challenge – demies vitesse gardiens' }, // J1 : ignoré
  { debut: new Date('2027-05-23T09:00:00Z'), activiteLabel: 'Challenge – demies vitesse gardiens' },
  { debut: new Date('2027-05-23T08:00:00Z'), activiteLabel: 'Challenge – demies vitesse' }, // joueurs
  { debut: new Date('2027-05-22T10:00:00Z'), activiteLabel: 'Challenge – mitraillette' }, // J1 : ignoré
  { debut: new Date('2027-05-23T12:00:00Z'), activiteLabel: 'Challenge – mitraillette' },
];

describe('GetChallengeGardienFinalesUseCase', () => {
  const candidats: CandidatJ1[] = Array.from({ length: 12 }, (_, i) => i + 1).map((r) => ({
    taJoueurId: r, taEquipeId: r, numero: r, prenom: `P${r}`, nom: `N${r}`, tempsJ1Ms: 10_000 + r,
  }));
  const tirage = composerQuarts(qualifierJ1(candidats, FINALES_GARDIENS), FINALES_GARDIENS);
  const course = (tour: TourFinale, numero: number, ordre: number[]): ResultatCourse => ({
    tour, numero, valideeLe: new Date(0),
    arrivees: ordre.map((taJoueurId, i) => ({ taJoueurId, place: i + 1, abandon: false })),
  });
  const etat = (p: Partial<EtatFinalesVitesse> = {}): EtatFinalesVitesse => ({
    editionId: 3, candidats, equipes: new Map([[1, 'Rennes']]), tirage: [], resultats: [], ...p,
  });
  const lire = (gardiens: EtatFinalesVitesse | null, players: ChallengeGardienJ3Player[] = [], joueurs: EtatFinalesVitesse | null = null) =>
    new GetChallengeGardienFinalesUseCase(
      { findAll: () => Promise.resolve(players) },
      matchs,
      new InMemoryChallengeFinalesVitesseReader(joueurs, AGENDA, gardiens),
    ).execute();

  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2027-05-23T06:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('avant les courses : 4 demies de 3 provisoires, finale en attente, ni quart ni phase QF', async () => {
    const r = await lire(etat());
    expect(r).toMatchObject({ format: 'J2_2027', fige: false, winnerId: null });
    expect(Object.keys(r.slots)).toEqual(['DF1', 'DF2', 'DF3', 'DF4', 'F1']);
    expect(['DF1', 'DF2', 'DF3', 'DF4'].map((s) => r.slots[s as 'DF1'].map((p) => p.id))).toEqual([
      ['1', '8', '9'], ['2', '7', '10'], ['3', '6', '11'], ['4', '5', '12'],
    ]);
    expect(r.slots.DF1[0]).toMatchObject({ name: 'P1 N1', teamId: '1', teamName: 'Rennes', rangJ1: 1 });
    expect(Object.keys(r.phases).sort()).toEqual(['DF', 'F']);
    expect(r.courses!.F1).toEqual({ statut: 'EN_ATTENTE' });
    expect(r.qualifies).toHaveLength(12);
  });

  it('horaires : créneaux « gardiens » du J2 seulement', async () => {
    const { phases } = await lire(etat());
    expect(phases.DF!.scheduledAt).toBe('2027-05-23T11:00:00+02:00');
    expect(phases.F!.scheduledAt).toBeNull();
  });

  it('demies finies → finalistes ; finale → vainqueur et places', async () => {
    const demies = [course('DF', 1, [9, 1, 8]), course('DF', 2, [2, 7, 10]), course('DF', 3, [3, 6, 11]), course('DF', 4, [4, 5, 12])];
    let r = await lire(etat({ tirage, resultats: demies }));
    expect(r.slots.DF1.map((p) => [p.id, p.status])).toEqual([['9', 'qualified'], ['1', undefined], ['8', undefined]]);
    expect(r.slots.F1.map((p) => [p.id, p.status])).toEqual([['2', 'finalist'], ['3', 'finalist'], ['4', 'finalist'], ['9', 'finalist']]);
    r = await lire(etat({ tirage, resultats: [...demies, course('F', 1, [9, 4, 2, 3])] }));
    expect(r.winnerId).toBe('9');
    expect(r.slots.F1.map((p) => [p.id, p.place])).toEqual([['9', 1], ['4', 2], ['2', 3], ['3', 4]]);
    expect([r.phases.DF!.status, r.phases.F!.status]).toEqual(['finished', 'finished']);
  });

  describe('repli sur GARDIEN_DF/F/V', () => {
    const p = (id: string, df: string, f = '', v = ''): ChallengeGardienJ3Player => ({ id, name: `G${id}`, teamId: '1', teamName: 'Rennes', df, f, v });
    const anciens = [p('50', 'DF1', 'F', 'V'), p('51', ' df1 ', 'F'), p('52', 'DF2'), p('53', '')];

    it('résultats de l’édition passée : demies, finalistes et vainqueur', async () => {
      const r = await lire(null, anciens);
      expect(r).toMatchObject({ format: 'HERITE', winnerId: '50' });
      expect(r.slots.DF1.map((x) => [x.id, x.status])).toEqual([['50', 'qualified'], ['51', 'qualified']]);
      expect(r.slots.DF2.map((x) => [x.id, x.status])).toEqual([['52', undefined]]);
      expect(r.slots.F1.map((x) => [x.id, x.status])).toEqual([['50', 'winner'], ['51', 'finalist']]);
      expect(r.phases.F).toMatchObject({ visible: true, status: 'finished' });
      expect(r.courses).toBeUndefined();
    });

    it('rien de figé : l’hérité prime s’il existe ; un tirage figé l’emporte', async () => {
      expect((await lire(etat(), anciens)).format).toBe('HERITE');
      expect((await lire(etat(), [p('53', ' ')])).format).toBe('J2_2027');
      expect((await lire(etat({ tirage }), anciens)).format).toBe('J2_2027');
    });

    it('aucune donnée : réponse vide, phases masquées ; l’état des joueurs n’est jamais repris', async () => {
      const r = await lire(null, [], etat());
      expect(r).toMatchObject({ format: 'HERITE', winnerId: null, slots: { F1: [] } });
      expect([r.phases.DF!.visible, r.phases.F!.visible]).toEqual([false, false]);
    });
  });
});

describe('GetChallengeMitrailletteUseCase', () => {
  const g = (taJoueurId: number, tempsGammesMs: number | null, etat: EtatMitraillette) => ({
    taJoueurId, taEquipeId: 10, numero: 1, prenom: 'Zoé', nom: `N${taJoueurId}`, equipeNom: 'Rennes', tempsGammesMs, etat,
  });
  const lire = (etat: EtatMitraillettePublic | null, agenda = AGENDA) =>
    new GetChallengeMitrailletteUseCase(
      new InMemoryChallengeMitrailletteReader(etat),
      new InMemoryChallengeFinalesVitesseReader(null, agenda),
      matchs,
    ).execute();
  const gardiens = [g(1, 20_000, { statut: 'SAISI', buts: 3 }), g(2, null, { statut: 'SAISI', buts: 0 }), g(3, 1, { statut: 'ABSENT' }), g(4, 2, { statut: 'A_PASSER' })];

  it('classement, avancement, pénalité et horaire du J2', async () => {
    const r = await lire({ gardiens, penaliteButS: 5 });
    expect(r).toMatchObject({ disponible: true, penaliteButS: 5, passes: 2, total: 4, scheduledAt: '2027-05-23T14:00:00+02:00' });
    expect(r.classement).toEqual([
      { rang: 1, id: '2', name: 'Zoé N2', teamId: '10', teamName: 'Rennes', buts: 0, resultatMs: 0, tempsGammesMs: null },
      { rang: 2, id: '1', name: 'Zoé N1', teamId: '10', teamName: 'Rennes', buts: 3, resultatMs: 15_000, tempsGammesMs: 20_000 },
    ]);
  });

  it('critère 3 : la pénalité à 4 s change les temps publics', async () => {
    expect((await lire({ gardiens, penaliteButS: 4 })).classement.map((c) => c.resultatMs)).toEqual([0, 12_000]);
  });

  it('migration absente : indisponible, sans erreur ; sans créneau, pas d’horaire', async () => {
    expect(await lire(null, [])).toEqual({ disponible: false, penaliteButS: null, scheduledAt: null, passes: 0, total: 0, classement: [] });
  });
});
