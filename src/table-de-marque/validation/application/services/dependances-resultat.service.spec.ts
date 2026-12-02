import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { DependancesResultatService } from './dependances-resultat.service';

// Spec tdm-validation-resultat-et-impact, track A4.3 (match à élimination) et A4.4 (dépendances).

const slot = (id: number, numMatch: number, o: Partial<{ source: number | null; poule: string | null; cote: 1 | 2 }> = {}) =>
  new PlanningMatchSlot(id, 2027, numMatch, o.cote ?? 1, 'ref', 'lib', o.source ?? null, o.poule ?? null, o.poule ? 1 : null, false, null, null, null, false);

const ligne = (numMatch: number, o: Partial<{ phase: string | null; pouleCode: string | null; jour: string | null }> = {}) => ({
  type: 'match' as const,
  numMatch,
  phase: o.phase ?? 'brassage',
  pouleCode: o.pouleCode === undefined ? 'A' : o.pouleCode,
  jour: o.jour === undefined ? 'J1' : o.jour,
});

function make(lignes: unknown[] = [], sources: PlanningMatchSlot[] = [], poule: PlanningMatchSlot[] = []) {
  const agendaRepo = { findLignes: jest.fn().mockResolvedValue(lignes) };
  const slotRepo = {
    findTousParNumMatchSource: jest.fn().mockResolvedValue(sources),
    findByPoule: jest.fn().mockResolvedValue(poule),
  };
  const lives = new Map<number, MatchLiveEtat>();
  const matchLiveRepo = {
    findByNumMatch: jest.fn(async (n: number) => {
      const e = lives.get(n);
      return e ? new MatchLive(n, e, 0, false, null, 0, 0, new Date(), new Date()) : null;
    }),
  };
  const service = new DependancesResultatService(agendaRepo as any, slotRepo as any, matchLiveRepo as any);
  return { service, agendaRepo, slotRepo, lives };
}

describe('DependancesResultatService', () => {
  describe('ligneAgenda', () => {
    it('ligne du match, en ignorant les surfaçages', async () => {
      const { service } = make([{ type: 'surfacage', numMatch: 29 }, ligne(29)]);
      expect(await service.ligneAgenda(29)).toMatchObject({ type: 'match', numMatch: 29 });
      expect(await service.ligneAgenda(99)).toBeNull();
    });
  });

  describe('estAElimination', () => {
    it('vrai si une place attend le vainqueur ou le perdant (sans lire l’agenda)', async () => {
      const { service, agendaRepo } = make([], [slot(1, 43, { source: 41 })]);
      expect(await service.estAElimination(41)).toBe(true);
      expect(agendaRepo.findLignes).not.toHaveBeenCalled();
    });

    it('vrai pour une finale sans aval (phase finales, hors poule)', async () => {
      const { service } = make([ligne(44, { phase: 'finales', pouleCode: null, jour: 'J3' })]);
      expect(await service.estAElimination(44)).toBe(true);
    });

    it('faux pour un carré J3 (finales avec poule) : égalité admise', async () => {
      const { service } = make([ligne(45, { phase: 'finales', pouleCode: 'I', jour: 'J3' })]);
      expect(await service.estAElimination(45)).toBe(false);
    });

    it('faux pour un match de poule ou hors agenda', async () => {
      const { service } = make([ligne(29)]);
      expect(await service.estAElimination(29)).toBe(false);
      expect(await service.estAElimination(99)).toBe(false);
    });

    it('ligne fournie (même null) : agenda non relu', async () => {
      const { service, agendaRepo } = make();
      expect(await service.estAElimination(44, null)).toBe(false);
      expect(agendaRepo.findLignes).not.toHaveBeenCalled();
    });
  });

  describe('placesDependantes', () => {
    it('match de poule J1/J2 : places sources + toutes les places de la poule, sans doublon, triées', async () => {
      const s1 = slot(1, 33, { poule: 'A', cote: 2 });
      const s2 = slot(2, 31, { poule: 'A' });
      const s3 = slot(3, 38, { source: 29 });
      const { service, slotRepo } = make([ligne(29)], [s3, s1], [s1, s2]);

      const places = await service.placesDependantes(29, 2027);

      expect(slotRepo.findByPoule).toHaveBeenCalledWith(2027, 'A');
      expect(places.map((s) => s.id)).toEqual([2, 1, 3]);
    });

    it.each([
      ['J3 avec poule (carré)', ligne(45, { phase: 'finales', pouleCode: 'I', jour: 'J3' })],
      ['hors poule', ligne(41, { phase: 'finales', pouleCode: null, jour: 'J3' })],
      ['jour inconnu', ligne(29, { jour: null })],
    ])('%s : seulement les places sources', async (_l, l) => {
      const { service, slotRepo } = make([], [slot(9, 43, { source: l.numMatch })]);
      const places = await service.placesDependantes(l.numMatch, 2027, l as any);
      expect(slotRepo.findByPoule).not.toHaveBeenCalled();
      expect(places.map((s) => s.id)).toEqual([9]);
    });
  });

  describe('matchsBloquants', () => {
    it('matchs des places dont l’état est EN_COURS ou au-delà, une seule fois chacun, triés', async () => {
      const { service, lives } = make();
      lives.set(33, MatchLiveEtat.EN_COURS);
      lives.set(31, MatchLiveEtat.VALIDE);
      lives.set(32, MatchLiveEtat.ANNONCE);
      lives.set(34, MatchLiveEtat.PLANIFIE);

      const bloquants = await service.matchsBloquants([
        slot(1, 33), slot(2, 33, { cote: 2 }), slot(3, 31), slot(4, 32), slot(5, 34), slot(6, 35),
      ]);

      expect(bloquants).toEqual([
        { numMatch: 31, etat: 'VALIDE' },
        { numMatch: 33, etat: 'EN_COURS' },
      ]);
    });
  });
});
