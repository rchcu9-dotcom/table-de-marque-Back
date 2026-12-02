import { ConflictException } from '@nestjs/common';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  ETATS_SAISIE,
  MESSAGE_SAISIE_CHRONO,
  assertSaisieAutorisee,
  saisieAutorisee,
} from './saisie-autorisee';

// docs/specs/tdm-saisie-ergonomique-et-controles.md §2.1
describe('saisie-autorisee', () => {
  it('garde-fou : exactement EN_PAUSE et TERMINE (la feature 4 n’ajoute pas VALIDE)', () => {
    expect([...ETATS_SAISIE].sort()).toEqual([MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE].sort());
  });

  it.each([MatchLiveEtat.EN_PAUSE, MatchLiveEtat.TERMINE])('%s : autorisée', (etat) => {
    expect(saisieAutorisee(etat)).toBe(true);
    expect(() => assertSaisieAutorisee(etat)).not.toThrow();
  });

  it('EN_COURS : 409 avec le message de la spec', () => {
    expect(saisieAutorisee(MatchLiveEtat.EN_COURS)).toBe(false);
    expect(() => assertSaisieAutorisee(MatchLiveEtat.EN_COURS)).toThrow(
      new ConflictException(MESSAGE_SAISIE_CHRONO),
    );
    expect(MESSAGE_SAISIE_CHRONO).toBe('Chrono en marche : arrête-le pour saisir un but ou une pénalité.');
  });

  it.each([MatchLiveEtat.PLANIFIE, MatchLiveEtat.ANNONCE])('%s : 409 avec l’état dans le message', (etat) => {
    let erreur: unknown;
    try {
      assertSaisieAutorisee(etat);
    } catch (e) {
      erreur = e;
    }
    expect(erreur).toBeInstanceOf(ConflictException);
    expect((erreur as Error).message).toContain(etat);
  });
});
