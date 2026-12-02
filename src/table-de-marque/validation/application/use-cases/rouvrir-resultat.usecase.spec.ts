import { ConflictException, NotFoundException } from '@nestjs/common';
import { PlanningMatchSlot } from '@/planning/domain/entities/planning-match-slot.entity';
import { MatchLive } from '@/table-de-marque/domain/entities/match-live.entity';
import { MatchLiveEtat } from '@/table-de-marque/domain/enums/match-live-etat.enum';
import { messageResultatUtilise, RouvrirResultatUseCase } from './rouvrir-resultat.usecase';

// Spec tdm-validation-resultat-et-impact §2.4, track A4.4.

const live = (etat: MatchLiveEtat) => new MatchLive(29, etat, 1620, false, null, 3, 1, new Date(), new Date());
const slot = (id: number, numMatch: number, resolu: boolean, manuel = false) =>
  new PlanningMatchSlot(id, 2027, numMatch, 1, 'ref', `lib${id}`, null, 'A', 1, resolu, resolu ? 1 : null, resolu ? 'Rennes' : null, null, manuel);

function make(o: { etat?: MatchLiveEtat; slots?: PlanningMatchSlot[]; bloquants?: unknown[]; edition?: boolean } = {}) {
  const deps = {
    matchLiveRepo: {
      findByNumMatch: jest.fn().mockResolvedValueOnce(live(o.etat ?? MatchLiveEtat.VALIDE)).mockResolvedValue(live(MatchLiveEtat.TERMINE)),
    },
    dependances: {
      ligneAgenda: jest.fn().mockResolvedValue({ numMatch: 29, pouleCode: 'A', jour: 'J1' }),
      placesDependantes: jest.fn().mockResolvedValue(o.slots ?? []),
      matchsBloquants: jest.fn().mockResolvedValue(o.bloquants ?? []),
    },
    transaction: { rouvrir: jest.fn().mockResolvedValue(undefined) },
    editionResolver: {
      getEditionActive: o.edition === false ? jest.fn().mockRejectedValue(new Error('x')) : jest.fn().mockResolvedValue({ id: 2027 }),
    },
    stream: { emit: jest.fn() },
  };
  const usecase = new RouvrirResultatUseCase(
    deps.matchLiveRepo as any, deps.dependances as any, deps.transaction as any, deps.editionResolver as any, deps.stream as any,
  );
  return { usecase, ...deps };
}

describe('RouvrirResultatUseCase', () => {
  it('ne retire que les places résolues automatiquement ; les manuelles sont conservées', async () => {
    const auto = slot(1, 31, true);
    const manuel = slot(2, 32, true, true);
    const attente = slot(3, 33, false);
    const d = make({ slots: [auto, manuel, attente] });

    const r = await d.usecase.execute(29, { motif: 'Erreur de buteur' }, 12);

    expect(d.transaction.rouvrir).toHaveBeenCalledWith({ numMatch: 29, motif: 'Erreur de buteur', utilisateurId: 12, slots: [auto] });
    expect(r.placesRetirees).toEqual([expect.objectContaining({ slotId: 1, numMatch: 31 })]);
    expect(r.placesConservees).toEqual([expect.objectContaining({ slotId: 2, raison: expect.stringMatching(/manuellement/) })]);
    expect(r.matchLive.etat).toBe(MatchLiveEtat.TERMINE);
    expect(d.stream.emit.mock.calls[1][0]).toMatchObject({ type: 'resultat-match', action: 'ROUVRIR', pouleCode: 'A', matchsModifies: [31] });
    expect(JSON.stringify(d.stream.emit.mock.calls)).not.toMatch(/Erreur de buteur/);
  });

  it('404 sans match_live ; 409 si le résultat n’est pas validé', async () => {
    const absent = make();
    absent.matchLiveRepo.findByNumMatch.mockReset().mockResolvedValue(null);
    await expect(absent.usecase.execute(29, { motif: 'abcde' }, 1)).rejects.toBeInstanceOf(NotFoundException);

    const termine = make({ etat: MatchLiveEtat.TERMINE });
    await expect(termine.usecase.execute(29, { motif: 'abcde' }, 1)).rejects.toBeInstanceOf(ConflictException);
    expect(termine.dependances.placesDependantes).not.toHaveBeenCalled();
  });

  it('409 RESULTAT_UTILISE avec les matchs bloquants, sans transaction', async () => {
    const d = make({ slots: [slot(1, 33, true)], bloquants: [{ numMatch: 33, etat: 'EN_COURS' }] });

    const e = await d.usecase.execute(29, { motif: 'abcde' }, 1).catch((x) => x);

    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getResponse()).toEqual({
      code: 'RESULTAT_UTILISE',
      message: "Le N°33 a déjà commencé : la correction se fait depuis l'administration, par un organisateur.",
      matchsBloquants: [{ numMatch: 33, etat: 'EN_COURS' }],
    });
    expect(d.transaction.rouvrir).not.toHaveBeenCalled();
    expect(d.stream.emit).not.toHaveBeenCalled();
  });

  it('sans édition active : réouverture sans place à retirer', async () => {
    const d = make({ edition: false });
    const r = await d.usecase.execute(29, { motif: 'abcde' }, 1);
    expect(d.dependances.placesDependantes).not.toHaveBeenCalled();
    expect(d.transaction.rouvrir).toHaveBeenCalledWith(expect.objectContaining({ slots: [] }));
    expect(r.placesRetirees).toEqual([]);
  });
});

describe('messageResultatUtilise', () => {
  it('singulier et pluriel', () => {
    expect(messageResultatUtilise([{ numMatch: 33, etat: 'EN_COURS' }])).toMatch(/^Le N°33 a déjà commencé/);
    expect(
      messageResultatUtilise([
        { numMatch: 33, etat: 'EN_COURS' },
        { numMatch: 35, etat: 'VALIDE' },
      ]),
    ).toMatch(/^Les N°33, N°35 ont déjà commencé : la correction se fait depuis l'administration/);
  });
});
