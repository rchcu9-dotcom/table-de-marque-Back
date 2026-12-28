import { GetChallengeVitesseFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-vitesse-finales.usecase';
import type { EtatFinalesVitesse } from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import type { ChallengeVitesseJ3Player } from '@/domain/challenge/repositories/challenge-vitesse-j3.repository';
import {
  composerQuarts,
  qualifierJ1,
  type CandidatJ1,
  type CreneauChallengeJour,
  type ResultatCourse,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import { Match } from '@/domain/match/entities/match.entity';
import type { MatchRepository } from '@/domain/match/repositories/match.repository';
import { InMemoryChallengeFinalesVitesseReader } from '@/infrastructure/persistence/memory/in-memory-challenge-finales-vitesse.reader';

// docs/specs/challenge-saisie-j2-finales-vitesse-joueurs.md — lecture publique du J2 (Arch A4, A5).

const candidats = (n = 24): CandidatJ1[] =>
  Array.from({ length: n }, (_, i) => i + 1).map((r) => ({
    taJoueurId: r, taEquipeId: r <= 12 ? r : 25 - r, numero: r, prenom: `P${r}`, nom: `N${r}`, tempsJ1Ms: 10_000 + r,
  }));
const etat = (p: Partial<EtatFinalesVitesse> = {}): EtatFinalesVitesse => ({
  editionId: 3,
  candidats: candidats(),
  equipes: new Map([[1, 'Rennes']]),
  tirage: [],
  resultats: [],
  ...p,
});
const tirage = composerQuarts(qualifierJ1(candidats()));
const course = (tour: TourFinale, numero: number, ordre: number[], abandons: number[] = []): ResultatCourse => ({
  tour,
  numero,
  valideeLe: new Date(0),
  arrivees: [
    ...ordre.map((taJoueurId, i) => ({ taJoueurId, place: i + 1, abandon: false })),
    ...abandons.map((taJoueurId) => ({ taJoueurId, place: null, abandon: true })),
  ],
});
const quarts = Array.from({ length: 8 }, (_, i) => i + 1).map((q) => course('QF', q, [q, 8 + q, 25 - q]));
const demies = [course('DF', 1, [1, 4, 5, 8]), course('DF', 2, [2, 3, 6, 7])];

const match = (id: string, date: string, jour: 'J1' | 'J2', type: '5v5' | '3v3' = '5v5') =>
  new Match(id, new Date(date), 'A', 'B', 'planned', null, null, null, null, null, null, type, 'GG', null, jour);
const MATCHS = [
  match('1', '2027-05-22T07:00:00Z', 'J1'),
  match('2', '2027-05-23T07:00:00Z', 'J2'),
  match('101', '2027-05-23T08:00:00Z', 'J2', '3v3'),
];
const AGENDA: CreneauChallengeJour[] = [
  { debut: new Date('2027-05-22T09:00:00Z'), activiteLabel: 'Challenge – quarts vitesse' }, // J1 : ignoré
  { debut: new Date('2027-05-23T09:00:00Z'), activiteLabel: 'Challenge – quarts vitesse' },
  { debut: new Date('2027-05-23T10:00:00Z'), activiteLabel: 'Challenge – demies vitesse' },
];

const lire = (e: EtatFinalesVitesse | null, creneaux = AGENDA, players: ChallengeVitesseJ3Player[] = []) =>
  new GetChallengeVitesseFinalesUseCase(
    { findAll: () => Promise.resolve(players) },
    { findAll: () => Promise.resolve(MATCHS) } as unknown as MatchRepository,
    new InMemoryChallengeFinalesVitesseReader(e, creneaux),
  ).execute();
const statuts = (r: Awaited<ReturnType<typeof lire>>) => [r.phases!.QF.status, r.phases!.DF.status, r.phases!.F.status];

describe('GetChallengeVitesseFinalesUseCase : format du J2', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2027-05-23T06:00:00Z')));
  afterEach(() => jest.useRealTimers());

  it('avant les courses : composition provisoire 8×3, demies et finale en attente', async () => {
    const r = await lire(etat());
    expect(r).toMatchObject({ format: 'J2_2027', fige: false, winnerId: null });
    expect(Object.keys(r.slots)).toEqual(['QF1', 'QF2', 'QF3', 'QF4', 'QF5', 'QF6', 'QF7', 'QF8', 'DF1', 'DF2', 'F1']);
    expect(r.slots.QF1).toEqual([
      { id: '1', name: 'P1 N1', teamId: '1', teamName: 'Rennes', rangJ1: 1, tempsJ1Ms: 10_001 },
      { id: '9', name: 'P9 N9', teamId: '9', teamName: null, rangJ1: 9, tempsJ1Ms: 10_009 },
      { id: '24', name: 'P24 N24', teamId: '1', teamName: 'Rennes', rangJ1: 24, tempsJ1Ms: 10_024 },
    ]);
    expect(r.courses).toMatchObject({ QF1: { statut: 'A_COURIR' }, DF1: { statut: 'EN_ATTENTE' }, F1: { statut: 'EN_ATTENTE' } });
    expect(r.slots.DF1).toEqual([]);
    expect(r.qualifies).toHaveLength(24);
    expect(r.qualifies![8]).toMatchObject({ id: '9', quart: 1 });
  });

  it('horaires : ceux de l’agenda au J2, null sans créneau (rien en dur)', async () => {
    const { phases } = await lire(etat());
    expect(phases!.QF).toEqual({ label: 'Quarts de finale', scheduledAt: '2027-05-23T11:00:00+02:00', status: 'planned', visible: true, homeVisible: false });
    expect(phases!.DF).toMatchObject({ label: 'Demi-finales', scheduledAt: '2027-05-23T12:00:00+02:00', visible: false });
    expect(phases!.F).toMatchObject({ label: 'Finale', scheduledAt: null });
    expect(Object.values((await lire(etat(), [])).phases!).map((p) => p.scheduledAt)).toEqual([null, null, null]);
  });

  it('statut des phases : horaire passé et tour jouable → ongoing ; tour non jouable → planned', async () => {
    jest.setSystemTime(new Date('2027-05-23T10:30:00Z'));
    const r = await lire(etat());
    expect(statuts(r)).toEqual(['ongoing', 'planned', 'planned']);
    expect(r.phases!.QF.homeVisible).toBe(true); // dernier 3v3 terminé
    expect(r.phases!.DF.homeVisible).toBe(false); // aucun partant
  });

  it('une course validée suffit pour ongoing, sans horaire ; places, abandon et qualifié', async () => {
    const r = await lire(etat({ tirage, resultats: [course('QF', 1, [24, 1], [9])] }), []);
    expect(r.fige).toBe(true);
    expect(statuts(r)).toEqual(['ongoing', 'planned', 'planned']);
    expect(r.slots.QF1.map((p) => [p.id, p.place, p.abandon, p.status])).toEqual([
      ['24', 1, false, 'qualified'], ['1', 2, false, undefined], ['9', null, true, undefined],
    ]);
  });

  it('quarts finis → demies 2×4 ; demies finies → finalistes ; finale → vainqueur', async () => {
    let r = await lire(etat({ tirage, resultats: quarts }));
    expect(statuts(r)).toEqual(['finished', 'planned', 'planned']);
    expect([r.slots.DF1, r.slots.DF2].map((s) => s.map((p) => p.id))).toEqual([['1', '4', '5', '8'], ['2', '3', '6', '7']]);
    r = await lire(etat({ tirage, resultats: [...quarts, ...demies] }));
    expect(r.slots.F1.map((p) => [p.id, p.status])).toEqual([['1', 'finalist'], ['2', 'finalist'], ['3', 'finalist'], ['4', 'finalist']]);
    r = await lire(etat({ tirage, resultats: [...quarts, ...demies, course('F', 1, [3, 1, 4], [2])] }));
    expect(statuts(r)).toEqual(['finished', 'finished', 'finished']);
    expect(r.winnerId).toBe('3');
    expect(r.slots.F1.map((p) => [p.id, p.place, p.status])).toEqual([['3', 1, 'winner'], ['1', 2, 'finalist'], ['4', 3, 'finalist'], ['2', null, 'finalist']]);
  });

  it('moins de 8 qualifiés : aucun quart, sans erreur', async () => {
    const r = await lire(etat({ candidats: candidats(7) }));
    expect(r.format).toBe('J2_2027');
    expect(Object.values(r.slots).flat()).toEqual([]);
    expect(r.phases!.QF.visible).toBe(false);
  });

  describe('repli sur QF/DF/F/V', () => {
    const vainqueur: ChallengeVitesseJ3Player = { id: '50', name: 'Ancien', teamId: '1', teamName: 'Rennes', qf: 'QF1', df: 'DF1', f: 'F', v: 'V' };

    it('tables absentes (état null)', async () => {
      const r = await lire(null, AGENDA, [vainqueur]);
      expect(r).toMatchObject({ format: 'HERITE', winnerId: '50' });
      expect(r.slots.F1[0].status).toBe('winner');
      expect(r.courses).toBeUndefined();
    });

    it('rien de figé et colonnes remplies ; colonnes vides → J2 ; tirage figé → J2', async () => {
      expect((await lire(etat(), AGENDA, [vainqueur])).format).toBe('HERITE');
      expect((await lire(etat(), AGENDA, [{ ...vainqueur, qf: ' ', df: '', f: null, v: undefined }])).format).toBe('J2_2027');
      expect((await lire(etat({ tirage }), AGENDA, [vainqueur])).format).toBe('J2_2027');
    });
  });
});
