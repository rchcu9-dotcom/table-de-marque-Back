import { MatchTypePenalite } from '../../domain/entities/match-type-penalite.entity';
import { ReglesMatchService, dureePenaliteValide } from './regles-match.service';

type Phase = 'brassage' | 'qualification' | 'finales' | null;

function makeService(opts: {
  edition?: { id: number; dureeMatchPouleMin: number; dureeMatchFinalMin: number } | null;
  lignes?: Array<{ type: 'match'; numMatch: number; phase: Phase } | { type: 'surfacage'; numLigne: number }>;
  types?: MatchTypePenalite[];
}) {
  const editionResolver = {
    getEditionActive:
      opts.edition === null
        ? jest.fn().mockRejectedValue(new Error('Aucune édition'))
        : jest.fn().mockResolvedValue(opts.edition ?? { id: 7, dureeMatchPouleMin: 27, dureeMatchFinalMin: 33 }),
  };
  const agendaRepo = { findLignes: jest.fn().mockResolvedValue(opts.lignes ?? []) };
  const typeRepo = {
    findAllPourEdition: jest
      .fn()
      .mockResolvedValue(opts.types ?? [new MatchTypePenalite('mineure', 'Mineure', 60, true)]),
  };
  return {
    service: new ReglesMatchService(editionResolver as any, agendaRepo as any, typeRepo as any),
    typeRepo,
  };
}

describe('dureePenaliteValide', () => {
  it.each([30, 60, 90, 600, 1200])('%i s : valide', (s) => expect(dureePenaliteValide(s)).toBe(true));
  it.each([0, 15, 45, 1230, 1500, 60.5, -30, Number.NaN])('%p s : invalide', (s) =>
    expect(dureePenaliteValide(s)).toBe(false),
  );
});

describe('ReglesMatchService', () => {
  it('match de poule : duree_match_poule_min × 60 ; types de l’édition active', async () => {
    const { service, typeRepo } = makeService({ lignes: [{ type: 'match', numMatch: 29, phase: 'brassage' }] });

    const regles = await service.getRegles(29);

    expect(regles).toEqual({
      numMatch: 29,
      tempsReglementaireSecondes: 27 * 60,
      typesPenalite: [{ code: 'mineure', libelle: 'Mineure', dureeSecondesDefaut: 60 }],
      dureePenaliteMin: 30,
      dureePenaliteMax: 1200,
      dureePenalitePas: 30,
    });
    expect(typeRepo.findAllPourEdition).toHaveBeenCalledWith(7);
  });

  it('phase finale : duree_match_final_min × 60', async () => {
    const { service } = makeService({ lignes: [{ type: 'match', numMatch: 50, phase: 'finales' }] });
    expect((await service.getRegles(50)).tempsReglementaireSecondes).toBe(33 * 60);
  });

  it.each<Phase>(['qualification', null])('phase %p (ou 3v3) : durée de poule', async (phase) => {
    const { service } = makeService({ lignes: [{ type: 'match', numMatch: 120, phase }] });
    expect((await service.getRegles(120)).tempsReglementaireSecondes).toBe(27 * 60);
  });

  it('match absent de l’agenda (ou ligne de surfaçage de même numéro) : durée de poule', async () => {
    const { service } = makeService({ lignes: [{ type: 'surfacage', numLigne: 99 }] });
    expect((await service.getRegles(99)).tempsReglementaireSecondes).toBe(27 * 60);
  });

  it('sans édition active : repli à 27 min et défauts des types (edition null)', async () => {
    const { service, typeRepo } = makeService({ edition: null });
    const regles = await service.getRegles(1);
    expect(regles.tempsReglementaireSecondes).toBe(27 * 60);
    expect(typeRepo.findAllPourEdition).toHaveBeenCalledWith(null);
  });
});
