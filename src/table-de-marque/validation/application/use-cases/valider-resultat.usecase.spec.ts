import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { MESSAGE_TAB_INTERDIT, pouleDuMatch, ValiderResultatUseCase } from './valider-resultat.usecase';

// Spec tdm-validation-resultat-et-impact §2.1–2.3, track A4.2 (ordre strict, erreurs).

const live = (etat: MatchLiveEtat, s1 = 3, s2 = 1, validation: MatchLive['validation'] = null) =>
  new MatchLive(29, etat, 1620, false, null, s1, s2, new Date(), new Date(), validation);

const IMPACT = { numMatch: 29, pouleCode: 'A', classement: [], placesAttribuees: [], placesEnAttente: [], erreurResolution: null };

function make(o: { etat?: MatchLiveEtat; s1?: number; s2?: number; elimination?: boolean; blocages?: unknown[]; edition?: boolean } = {}) {
  const lives = [live(o.etat ?? MatchLiveEtat.TERMINE, o.s1, o.s2), live(MatchLiveEtat.VALIDE, o.s1, o.s2, { initiales: 'JD', valideAt: new Date(), vainqueurTabEquipeId: null })];
  const deps = {
    matchLiveRepo: { findByNumMatch: jest.fn().mockResolvedValueOnce(lives[0]).mockResolvedValue(lives[1]) },
    matchWriter: { trouverEquipesMatch: jest.fn().mockResolvedValue({ equipeId1: 1, equipeId2: 2, equipe1Nom: 'A', equipe2Nom: 'B' }) },
    reglesService: { getRegles: jest.fn().mockResolvedValue({ numMatch: 29 }) },
    controleJournal: { controlerJournal: jest.fn().mockResolvedValue(o.blocages ?? []) },
    dependances: {
      ligneAgenda: jest.fn().mockResolvedValue({ numMatch: 29, pouleCode: 'A', jour: 'J1', phase: 'brassage' }),
      estAElimination: jest.fn().mockResolvedValue(o.elimination ?? false),
      placesDependantes: jest.fn().mockResolvedValue([]),
    },
    impact: {
      photographier: jest.fn().mockResolvedValue({ pouleCode: 'A', classement: [], slots: [] }),
      comparer: jest.fn().mockResolvedValue(IMPACT),
    },
    transaction: { valider: jest.fn().mockResolvedValue(undefined) },
    resolver: {
      resoudreApresResultat: jest.fn().mockResolvedValue([]),
      resoudrePoule: jest.fn().mockResolvedValue([]),
    },
    editionResolver: {
      getEditionActive: o.edition === false ? jest.fn().mockRejectedValue(new Error('aucune')) : jest.fn().mockResolvedValue({ id: 2027 }),
    },
    stream: { emit: jest.fn() },
  };
  const usecase = new ValiderResultatUseCase(
    deps.matchLiveRepo as any, deps.matchWriter as any, deps.reglesService as any, deps.controleJournal as any,
    deps.dependances as any, deps.impact as any, deps.transaction as any, deps.resolver as any,
    deps.editionResolver as any, deps.stream as any,
  );
  return { usecase, ...deps };
}

describe('ValiderResultatUseCase', () => {
  it('chemin nominal : transaction, résolution (confrontation + poules des équipes + poule de l’agenda), impact, SSE', async () => {
    const d = make();

    const r = await d.usecase.execute(29, { initiales: 'JD' }, 11);

    expect(d.transaction.valider).toHaveBeenCalledWith({ numMatch: 29, initiales: 'JD', vainqueurTabEquipeId: null, utilisateurId: 11 });
    expect(d.resolver.resoudreApresResultat).toHaveBeenCalledWith(29, 2027);
    expect(d.resolver.resoudrePoule).toHaveBeenCalledWith(2027, 'A');
    expect(d.impact.comparer).toHaveBeenCalledWith(29, expect.anything(), [], null);
    expect(r.impact).toBe(IMPACT);
    expect(r.matchLive.etat).toBe(MatchLiveEtat.VALIDE);
    expect(d.stream.emit.mock.calls.map((c) => c[0].type)).toEqual(['match-live', 'resultat-match']);
    expect(d.stream.emit.mock.calls[1][1]).toEqual({ retain: false });
  });

  it('photo « avant » prise AVANT la transaction', async () => {
    const d = make();
    const ordre: string[] = [];
    d.impact.photographier.mockImplementation(async () => { ordre.push('photo'); return { pouleCode: 'A', classement: [], slots: [] }; });
    d.transaction.valider.mockImplementation(async () => { ordre.push('tx'); });
    d.resolver.resoudreApresResultat.mockImplementation(async () => { ordre.push('resolution'); return []; });

    await d.usecase.execute(29, { initiales: 'JD' }, 11);

    expect(ordre).toEqual(['photo', 'tx', 'resolution']);
  });

  it('404 sans match_live', async () => {
    const d = make();
    d.matchLiveRepo.findByNumMatch.mockReset().mockResolvedValue(null);
    await expect(d.usecase.execute(29, { initiales: 'JD' }, 11)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('409 si déjà VALIDE ou pas encore TERMINE, sans lire le journal', async () => {
    for (const etat of [MatchLiveEtat.VALIDE, MatchLiveEtat.EN_PAUSE]) {
      const d = make({ etat });
      await expect(d.usecase.execute(29, { initiales: 'JD' }, 11)).rejects.toBeInstanceOf(ConflictException);
      expect(d.controleJournal.controlerJournal).not.toHaveBeenCalled();
    }
  });

  it('422 CONTROLES_BLOQUANTS avant toute autre vérification ni écriture', async () => {
    const d = make({ blocages: [{ code: 'X', message: 'm', cible: { type: 'but', id: 1 } }] });
    const e = await d.usecase.execute(29, { initiales: 'JD' }, 11).catch((x) => x);
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    expect(e.getResponse()).toMatchObject({ code: 'CONTROLES_BLOQUANTS', blocages: [{ code: 'X' }] });
    expect(d.dependances.estAElimination).not.toHaveBeenCalled();
    expect(d.transaction.valider).not.toHaveBeenCalled();
  });

  it('400 tirs au but : requis à égalité en élimination (message avec le score), interdits sinon', async () => {
    const requis = make({ s1: 2, s2: 2, elimination: true });
    await expect(requis.usecase.execute(29, { initiales: 'JD' }, 11)).rejects.toThrow(
      'Match à élimination à égalité (2–2) : indique le vainqueur aux tirs au but.',
    );
    const ok = make({ s1: 2, s2: 2, elimination: true });
    await ok.usecase.execute(29, { initiales: 'JD', vainqueurTabEquipeId: 2 }, 11);
    expect(ok.transaction.valider).toHaveBeenCalledWith(expect.objectContaining({ vainqueurTabEquipeId: 2 }));

    for (const o of [{ s1: 2, s2: 2, elimination: false }, { s1: 3, s2: 2, elimination: true }]) {
      const d = make(o);
      const e = await d.usecase.execute(29, { initiales: 'JD', vainqueurTabEquipeId: 1 }, 11).catch((x) => x);
      expect(e).toBeInstanceOf(BadRequestException);
      expect(e.message).toBe(MESSAGE_TAB_INTERDIT);
    }
  });

  it("échec du resolver après commit : validation conservée, erreur dans l'impact, SSE émis", async () => {
    const d = make();
    d.resolver.resoudreApresResultat.mockRejectedValue(new Error('verrou'));

    const r = await d.usecase.execute(29, { initiales: 'JD' }, 11);

    expect(r.matchLive.etat).toBe(MatchLiveEtat.VALIDE);
    expect(d.impact.comparer).toHaveBeenCalledWith(29, expect.anything(), [], expect.stringContaining('verrou'));
    expect(d.impact.comparer.mock.calls[0][3]).toMatch(/Revalider/);
    expect(d.stream.emit).toHaveBeenCalledTimes(2);
  });

  it("sans édition active : validation faite, aucune place cherchée, erreur de résolution signalée", async () => {
    const d = make({ edition: false });

    await d.usecase.execute(29, { initiales: 'JD' }, null);

    expect(d.dependances.placesDependantes).not.toHaveBeenCalled();
    expect(d.transaction.valider).toHaveBeenCalledWith(expect.objectContaining({ utilisateurId: null }));
    expect(d.resolver.resoudreApresResultat).not.toHaveBeenCalled();
    expect(d.impact.comparer.mock.calls[0][3]).toMatch(/aucune édition active/);
  });

  it('match hors poule : pas de revérification de poule supplémentaire, SSE pouleCode null', async () => {
    const d = make();
    d.dependances.ligneAgenda.mockResolvedValue({ numMatch: 41, pouleCode: null, jour: 'J3', phase: 'finales' });

    await d.usecase.execute(29, { initiales: 'JD' }, 11);

    expect(d.resolver.resoudrePoule).not.toHaveBeenCalled();
    expect(d.stream.emit.mock.calls[1][0]).toMatchObject({ pouleCode: null });
  });
});

describe('pouleDuMatch', () => {
  it.each([
    [{ pouleCode: 'A', jour: 'J1' }, 'A'],
    [{ pouleCode: 'E', jour: 'J2' }, 'E'],
    [{ pouleCode: 'I', jour: 'J3' }, null],
    [{ pouleCode: null, jour: 'J1' }, null],
    [null, null],
  ])('%j → %p', (ligne, attendu) => {
    expect(pouleDuMatch(ligne)).toBe(attendu);
  });
});
