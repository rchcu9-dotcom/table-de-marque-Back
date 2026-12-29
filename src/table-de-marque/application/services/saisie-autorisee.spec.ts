import { ConflictException } from '@nestjs/common';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  ETATS_SAISIE,
  assertSaisieAutorisee,
  saisieAutorisee,
} from './saisie-autorisee';

// docs/specs/tdm-saisie-chrono-en-marche-et-couleurs-statut.md §2.1
const PERMIS = [
  MatchLiveEtat.EN_COURS,
  MatchLiveEtat.EN_PAUSE,
  MatchLiveEtat.TERMINE,
];
const REFUSES = [
  MatchLiveEtat.PLANIFIE,
  MatchLiveEtat.ANNONCE,
  MatchLiveEtat.VALIDE,
];

describe('saisie-autorisee', () => {
  it('garde-fou : exactement EN_COURS, EN_PAUSE et TERMINE', () => {
    expect([...ETATS_SAISIE].sort()).toEqual([...PERMIS].sort());
    expect([...PERMIS, ...REFUSES].sort()).toEqual(
      Object.values(MatchLiveEtat).sort(),
    );
  });

  it.each(PERMIS)('%s : autorisée', (etat) => {
    expect(saisieAutorisee(etat)).toBe(true);
    expect(() => assertSaisieAutorisee(etat)).not.toThrow();
  });

  it.each(REFUSES)('%s : 409 avec l’état dans le message', (etat) => {
    expect(saisieAutorisee(etat)).toBe(false);
    expect(() => assertSaisieAutorisee(etat)).toThrow(
      new ConflictException(
        `Saisie impossible : le match est en état '${etat}'.`,
      ),
    );
  });
});
