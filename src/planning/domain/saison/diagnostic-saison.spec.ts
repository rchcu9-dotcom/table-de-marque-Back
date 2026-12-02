import { diagnostiquer, StatsMatchsTa } from './diagnostic-saison';
import { plageEdition } from './plage-edition';

const PLAGE_2027 = plageEdition(['2027-05-14', '2027-05-15', '2027-05-16']);
const stats = (s: Partial<StatsMatchsTa> = {}): StatsMatchsTa => ({
  total: 0,
  horsPlage: 0,
  premiere: null,
  derniere: null,
  ...s,
});

describe('diagnostiquer (B1–B3)', () => {
  it('critère 1 : TA_MATCHS contient la saison 2026 → SAISON_TA_MATCHS_HORS_SAISON, renvoi vers l’assistant', () => {
    const d = diagnostiquer({
      editionId: 2,
      plage: PLAGE_2027,
      editionProprietaireId: null,
      statsMatchs: stats({
        total: 78,
        horsPlage: 78,
        premiere: '2026-05-23 08:00:00',
        derniere: '2026-05-25 17:00:00',
      }),
    });
    expect(d.confirmationAutorisee).toBe(false);
    expect(d.refus?.code).toBe('SAISON_TA_MATCHS_HORS_SAISON');
    expect(d.refus?.message).toContain('Préparer la nouvelle saison');
    expect(d.refus?.details).toEqual({
      nbMatchsHorsSaison: 78,
      premiereDate: '2026-05-23 08:00:00',
      derniereDate: '2026-05-25 17:00:00',
    });
  });

  it('SAISON_TA_SANS_JOURS en premier, même si les matchs sont dans la plage', () => {
    const d = diagnostiquer({
      editionId: 2,
      plage: null,
      editionProprietaireId: 1,
      statsMatchs: null,
    });
    expect(d.refus?.code).toBe('SAISON_TA_SANS_JOURS');
    expect(d.confirmationAutorisee).toBe(false);
  });

  it('SAISON_TA_AUTRE_EDITION quand la dernière bascule a donné la main à une autre édition', () => {
    const d = diagnostiquer({
      editionId: 2,
      plage: PLAGE_2027,
      editionProprietaireId: 3,
      statsMatchs: stats(),
    });
    expect(d.refus).toMatchObject({
      code: 'SAISON_TA_AUTRE_EDITION',
      details: { editionProprietaireId: 3 },
    });
  });

  it('régime legacy (aucune bascule) : TA_MATCHS vide ou dans la plage → autorisé', () => {
    const d = diagnostiquer({
      editionId: 2,
      plage: PLAGE_2027,
      editionProprietaireId: null,
      statsMatchs: stats({ total: 30 }),
    });
    expect(d).toMatchObject({
      confirmationAutorisee: true,
      refus: null,
      editionProprietaireId: null,
    });
  });

  it('édition propriétaire : autorisée, mais les matchs hors plage refusent toujours', () => {
    expect(
      diagnostiquer({
        editionId: 2,
        plage: PLAGE_2027,
        editionProprietaireId: 2,
        statsMatchs: stats(),
      }).confirmationAutorisee,
    ).toBe(true);
    expect(
      diagnostiquer({
        editionId: 2,
        plage: PLAGE_2027,
        editionProprietaireId: 2,
        statsMatchs: stats({ total: 1, horsPlage: 1 }),
      }).refus?.code,
    ).toBe('SAISON_TA_MATCHS_HORS_SAISON');
  });
});
