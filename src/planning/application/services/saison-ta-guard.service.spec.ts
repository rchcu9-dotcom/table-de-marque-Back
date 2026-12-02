import { ConflictException } from '@nestjs/common';
import { SaisonTaGuardService } from './saison-ta-guard.service';
import {
  makeBascule,
  makeBasculeRepo,
  makeSaisonRepo,
} from '../use-cases/saison/__fixtures__/saison.fixtures';

const jour = (d: string) => ({
  id: 1,
  editionId: 2,
  date: new Date(`${d}T00:00:00.000Z`),
});

function makeGuard(jours = [jour('2027-05-14'), jour('2027-05-16')]) {
  const joursRepo = { findByEdition: jest.fn().mockResolvedValue(jours) };
  const saisonRepo = makeSaisonRepo();
  const basculeRepo = makeBasculeRepo();
  const guard = new SaisonTaGuardService(
    joursRepo as any,
    saisonRepo as any,
    basculeRepo as any,
  );
  return { guard, joursRepo, saisonRepo, basculeRepo };
}

async function refus(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(ConflictException);
    return (e as ConflictException).getResponse() as Record<string, any>;
  }
  throw new Error('409 attendu');
}

describe('SaisonTaGuardService (B1–B3)', () => {
  it('diagnostiquer : plage calculée depuis les jours, statsMatchs lus en SQL sur cette plage', async () => {
    const { guard, saisonRepo } = makeGuard();
    const d = await guard.diagnostiquer(2);
    expect(saisonRepo.statsMatchs).toHaveBeenCalledWith({
      debut: '2027-05-14 00:00:00',
      finExclue: '2027-05-17 00:00:00',
    });
    expect(d).toMatchObject({
      editionId: 2,
      confirmationAutorisee: true,
      editionProprietaireId: null,
    });
  });

  it('sans jours : pas de lecture de TA_MATCHS, refus SAISON_TA_SANS_JOURS', async () => {
    const { guard, saisonRepo } = makeGuard([]);
    const d = await guard.diagnostiquer(2);
    expect(saisonRepo.statsMatchs).not.toHaveBeenCalled();
    expect(d.refus?.code).toBe('SAISON_TA_SANS_JOURS');
  });

  it('editionProprietaire : bascule purgée en cours > dernière terminée > legacy (null)', async () => {
    const { guard, basculeRepo } = makeGuard();
    expect(await guard.editionProprietaire()).toBeNull();

    basculeRepo.derniereTerminee.mockResolvedValue(
      makeBascule({ editionId: 1, statut: 'TERMINEE' }),
    );
    expect(await guard.editionProprietaire()).toBe(1);

    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ editionId: 2, statut: 'DUMP_OK' }),
    );
    expect(await guard.editionProprietaire()).toBe(1);

    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ editionId: 2, statut: 'EQUIPES_SYNCHRONISEES' }),
    );
    expect(await guard.editionProprietaire()).toBe(2);

    expect(
      await guard.editionProprietaire(
        makeBascule({ editionId: 3, statut: 'PURGEE' }),
      ),
    ).toBe(3);
    expect(await guard.editionProprietaire(null)).toBe(1);
  });

  it('critère 1 : TA_MATCHS 2026 → 409 structuré avec lienAssistant', async () => {
    const { guard, saisonRepo } = makeGuard();
    saisonRepo.statsMatchs.mockResolvedValue({
      total: 78,
      horsPlage: 78,
      premiere: '2026-05-23 08:00:00',
      derniere: '2026-05-25 17:00:00',
    });
    const corps = await refus(guard.assertConfirmationAutorisee(2));
    expect(corps).toMatchObject({
      statusCode: 409,
      code: 'SAISON_TA_MATCHS_HORS_SAISON',
      lienAssistant: '/admin/nouvelle-saison',
      details: { nbMatchsHorsSaison: 78 },
    });
  });

  it('bascule de l’édition purgée mais équipes non synchronisées → BASCULE_EQUIPES_NON_SYNCHRONISEES', async () => {
    const { guard, basculeRepo } = makeGuard();
    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ id: 4, editionId: 2, statut: 'PURGEE' }),
    );
    const corps = await refus(guard.assertConfirmationAutorisee(2));
    expect(corps).toMatchObject({
      code: 'BASCULE_EQUIPES_NON_SYNCHRONISEES',
      details: { basculeId: 4 },
    });
  });

  it('autre édition propriétaire → SAISON_TA_AUTRE_EDITION', async () => {
    const { guard, basculeRepo } = makeGuard();
    basculeRepo.derniereTerminee.mockResolvedValue(
      makeBascule({ editionId: 1, statut: 'TERMINEE' }),
    );
    const corps = await refus(guard.assertConfirmationAutorisee(2));
    expect(corps.code).toBe('SAISON_TA_AUTRE_EDITION');
  });

  it('équipes synchronisées : la confirmation est autorisée', async () => {
    const { guard, basculeRepo } = makeGuard();
    basculeRepo.enCours.mockResolvedValue(
      makeBascule({ editionId: 2, statut: 'EQUIPES_SYNCHRONISEES' }),
    );
    await expect(guard.assertConfirmationAutorisee(2)).resolves.toBeUndefined();
  });
});
