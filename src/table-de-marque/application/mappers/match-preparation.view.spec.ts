import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import { toPreparationView } from './match-preparation.view';

const APPEL = new Date('2026-11-21T09:30:00.000Z');
const MAJ = new Date('2026-11-21T09:31:00.000Z');

describe('toPreparationView', () => {
  it('sérialise les heures en ISO et calcule « connue » depuis les ids TA_MATCHS', () => {
    const view = toPreparationView(
      new MatchPreparation(29, APPEL, null, true, false, 7, MAJ),
      { equipeId1: 10, equipeId2: null },
    );

    expect(view).toEqual({
      numMatch: 29,
      equipe1: { connue: true, appeleeAt: '2026-11-21T09:30:00.000Z' },
      equipe2: { connue: false, appeleeAt: null },
      feuillesVerifiees: true,
      arbitresPresents: false,
      complete: false,
      updatedAt: '2026-11-21T09:31:00.000Z',
    });
  });

  it("n'expose jamais updatedBy (la vue part sur le flux SSE public)", () => {
    const view = toPreparationView(
      new MatchPreparation(29, APPEL, APPEL, true, true, 42, MAJ),
      { equipeId1: 10, equipeId2: 20 },
    );

    expect(view).not.toHaveProperty('updatedBy');
    expect(JSON.stringify(view)).not.toContain('42');
    expect(view.complete).toBe(true);
  });

  it('préparation vide : updatedAt null', () => {
    const view = toPreparationView(MatchPreparation.vide(3), {
      equipeId1: null,
      equipeId2: null,
    });

    expect(view.updatedAt).toBeNull();
    expect(view.equipe1.connue).toBe(false);
    expect(view.equipe2.connue).toBe(false);
  });
});
