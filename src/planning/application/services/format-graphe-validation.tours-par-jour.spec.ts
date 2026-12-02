/**
 * Validation stricte des tours saisis par jour (spec planning-phase-sur-plusieurs-
 * jours, P5 et critère 3).
 */
import { FormatGrapheValidationService } from './format-graphe-validation.service';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { FormatGroupe } from '../../domain/entities/format/format-groupe.entity';
import {
  FormatPhase,
  FormatPhaseJour,
} from '../../domain/entities/format/format-phase.entity';
import { FormatPlace } from '../../domain/entities/format/format-place.entity';
import { makeJour } from './__fixtures__/planning.fixtures';

const places = (groupeId: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      new FormatPlace(
        groupeId * 100 + i + 1,
        groupeId,
        i + 1,
        'ALIAS',
        `P${i + 1}`,
        null,
      ),
  );

const phase = (
  id: number,
  nom: string,
  ordre: number,
  jours: FormatPhaseJour[],
) =>
  new FormatPhase(
    id,
    2,
    nom,
    ordre,
    jours.map((j) => j.editionJourId),
    jours,
  );

const JOURS = [
  makeJour({ id: 11, numeroJour: 1 }),
  makeJour({ id: 12, numeroJour: 2 }),
];

/** Brassage 2×n (phase 5) ; `groupesSupplementaires` pour d'autres phases. */
function graphe(
  joursBrassage: FormatPhaseJour[],
  tailles: number[] = [6, 6],
  autresPhases: FormatPhase[] = [],
  autresGroupes: FormatGroupe[] = [],
): FormatGraphe {
  return new FormatGraphe(
    2,
    [phase(5, 'Brassage', 1, joursBrassage), ...autresPhases],
    [
      ...tailles.map(
        (n, i) =>
          new FormatGroupe(
            12 + i,
            5,
            `Poule ${'AB'[i]}`,
            i + 1,
            places(12 + i, n),
          ),
      ),
      ...autresGroupes,
    ],
    [],
    false,
    null,
  );
}

describe('FormatGrapheValidationService.validerActivable — tours par jour (P5)', () => {
  const service = new FormatGrapheValidationService();

  it('J1 = 4, J2 = 1 pour 2 poules de 6 : valide', () => {
    expect(
      service.validerActivable(
        graphe([
          { editionJourId: 11, nbTours: 4 },
          { editionJourId: 12, nbTours: 1 },
        ]),
        JOURS,
      ),
    ).toEqual({ valide: true });
  });

  it('aucune saisie (répartition automatique) : valide', () => {
    expect(
      service.validerActivable(
        graphe([
          { editionJourId: 11, nbTours: null },
          { editionJourId: 12, nbTours: null },
        ]),
        JOURS,
      ),
    ).toEqual({ valide: true });
  });

  it('critère 3 : somme incohérente → message qui nomme la phase, les jours et les deux totaux', () => {
    const r = service.validerActivable(
      graphe([
        { editionJourId: 11, nbTours: 4 },
        { editionJourId: 12, nbTours: 2 },
      ]),
      JOURS,
    );
    expect(r).toEqual({
      valide: false,
      erreurs: [
        'Phase "Brassage" : 6 tours saisis (J1 = 4, J2 = 2) pour 5 tours de poule (Poule A : 6 équipes → 5 tours ; Poule B : 6 équipes → 5 tours)',
      ],
    });
  });

  it('jour sans saisie compté 0 et nommé dans le message', () => {
    const r = service.validerActivable(
      graphe([
        { editionJourId: 11, nbTours: 4 },
        { editionJourId: 12, nbTours: null },
      ]),
      JOURS,
    );
    expect(r.valide).toBe(false);
    if (!r.valide)
      expect(r.erreurs[0]).toContain(
        '4 tours saisis (J1 = 4, J2 = 0) pour 5 tours',
      );
  });

  it('jours non fournis : repli sur « jour id=… »', () => {
    const r = service.validerActivable(
      graphe([
        { editionJourId: 11, nbTours: 4 },
        { editionJourId: 12, nbTours: 2 },
      ]),
    );
    expect(r.valide).toBe(false);
    if (!r.valide)
      expect(r.erreurs[0]).toContain('(jour id=11 = 4, jour id=12 = 2)');
  });

  it('jours listés dans l’ordre numeroJour, quel que soit l’ordre des associations', () => {
    const r = service.validerActivable(
      graphe([
        { editionJourId: 12, nbTours: 3 },
        { editionJourId: 11, nbTours: 3 },
      ]),
      JOURS,
    );
    expect(r.valide).toBe(false);
    if (!r.valide) expect(r.erreurs[0]).toContain('(J1 = 3, J2 = 3)');
  });

  it('poules de tailles différentes : le total est le maximum des tours (P2)', () => {
    // Poule de 6 → 5 tours, poule de 4 → 3 tours : la phase compte 5 tours.
    expect(
      service.validerActivable(
        graphe(
          [
            { editionJourId: 11, nbTours: 3 },
            { editionJourId: 12, nbTours: 2 },
          ],
          [6, 4],
        ),
        JOURS,
      ),
    ).toEqual({ valide: true });
    const r = service.validerActivable(
      graphe(
        [
          { editionJourId: 11, nbTours: 2 },
          { editionJourId: 12, nbTours: 1 },
        ],
        [6, 4],
      ),
      JOURS,
    );
    expect(r.valide).toBe(false);
    if (!r.valide)
      expect(r.erreurs[0]).toContain(
        'pour 5 tours de poule (Poule A : 6 équipes → 5 tours ; Poule B : 4 équipes → 3 tours)',
      );
  });

  it('effectif impair : 5 équipes → 5 tours', () => {
    expect(
      service.validerActivable(
        graphe(
          [
            { editionJourId: 11, nbTours: 4 },
            { editionJourId: 12, nbTours: 1 },
          ],
          [5],
        ),
        JOURS,
      ),
    ).toEqual({ valide: true });
  });

  it('phase sans poule (matchs uniques) : nb_tours saisi ignoré, sans erreur', () => {
    const finales = phase(6, 'Finales', 2, [{ editionJourId: 12, nbTours: 7 }]);
    const finale = new FormatGroupe(20, 6, 'Finale', 1, places(20, 2));
    expect(
      service.validerActivable(
        graphe(
          [{ editionJourId: 11, nbTours: null }],
          [6, 6],
          [finales],
          [finale],
        ),
        JOURS,
      ),
    ).toEqual({ valide: true });
  });

  it('cumule l’erreur de tours avec les autres erreurs structurelles', () => {
    const vide = new FormatGroupe(30, 5, 'Vide', 3, []);
    const r = service.validerActivable(
      graphe(
        [
          { editionJourId: 11, nbTours: 1 },
          { editionJourId: 12, nbTours: 1 },
        ],
        [6, 6],
        [],
        [vide],
      ),
      JOURS,
    );
    expect(r.valide).toBe(false);
    if (!r.valide) {
      expect(r.erreurs).toHaveLength(2);
      expect(r.erreurs[1]).toMatch(/^Phase "Brassage" : 2 tours saisis/);
    }
  });

  it('validerPartiel ne contrôle pas les tours (construction en cours)', () => {
    expect(
      service.validerPartiel(
        graphe([
          { editionJourId: 11, nbTours: 4 },
          { editionJourId: 12, nbTours: 4 },
        ]),
      ),
    ).toEqual({ valide: true });
  });
});
