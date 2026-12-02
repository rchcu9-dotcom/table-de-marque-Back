import { InscriptionStatut } from '@/inscription/domain/enums/inscription-statut.enum';
import { FormatGraphe } from '../entities/format/format-graphe.entity';
import { FormatGroupe } from '../entities/format/format-groupe.entity';
import { FormatPhase } from '../entities/format/format-phase.entity';
import { FormatPlace } from '../entities/format/format-place.entity';
import {
  STATUTS_EXCLUS_SIMULATION,
  estRetenuePourSimulation,
  groupesPhase1,
  phase1Id,
  placesAffectablesPhase1,
} from './equipes-retenues';
import { makeGraphe2027 } from '../../application/services/__fixtures__/planning.fixtures';

describe('equipes-retenues', () => {
  describe('estRetenuePourSimulation (spec §2.5 : tout sauf liste d’attente et refusée)', () => {
    it.each([
      InscriptionStatut.CANDIDATE,
      InscriptionStatut.RESERVEE,
      InscriptionStatut.PAIEMENT_ATTENDU,
      InscriptionStatut.VALIDEE,
      InscriptionStatut.DOSSIER_EN_COURS,
      InscriptionStatut.DOSSIER_COMPLET,
    ])('retient %s', (statut) => {
      expect(estRetenuePourSimulation(statut)).toBe(true);
    });

    it.each([InscriptionStatut.LISTE_ATTENTE, InscriptionStatut.REFUSEE])(
      'exclut %s',
      (statut) => {
        expect(estRetenuePourSimulation(statut)).toBe(false);
      },
    );

    it('les statuts exclus sont exactement LISTE_ATTENTE et REFUSEE', () => {
      expect([...STATUTS_EXCLUS_SIMULATION].sort()).toEqual([
        'LISTE_ATTENTE',
        'REFUSEE',
      ]);
    });
  });

  describe('places de la phase 1', () => {
    it('phase1Id rend la phase d’ordre minimal, quel que soit l’ordre du tableau', () => {
      const graphe = new FormatGraphe(
        1,
        [
          new FormatPhase(7, 1, 'Finales', 2, []),
          new FormatPhase(3, 1, 'Poules', 1, []),
        ],
        [],
        [],
        false,
        null,
      );
      expect(phase1Id(graphe)).toBe(3);
    });

    it('graphe vide : aucune phase, aucun groupe, aucune place', () => {
      const vide = new FormatGraphe(1, [], [], [], false, null);
      expect(phase1Id(vide)).toBeNull();
      expect(groupesPhase1(vide)).toEqual([]);
      expect(placesAffectablesPhase1(vide)).toEqual([]);
    });

    it('ne rend que les places ALIAS de la phase 1, triées par groupe puis position', () => {
      const graphe = makeGraphe2027();
      const ids = placesAffectablesPhase1(graphe).map((p) => p.id);
      expect(ids).toEqual([
        101, 102, 103, 104, 105, 106, 201, 202, 203, 204, 205, 206,
      ]);
      expect(ids).not.toContain(301);
    });

    it('exclut les places LIEE d’un groupe de phase 1 et trie les positions', () => {
      const groupe = new FormatGroupe(10, 1, 'P', 1, [
        new FormatPlace(3, 10, 3, 'ALIAS', 'c', null),
        new FormatPlace(1, 10, 1, 'LIEE', null, 50),
        new FormatPlace(2, 10, 2, 'ALIAS', 'b', null),
      ]);
      const graphe = new FormatGraphe(
        1,
        [new FormatPhase(1, 1, 'P1', 1, [])],
        [groupe],
        [],
        false,
        null,
      );
      expect(placesAffectablesPhase1(graphe).map((p) => p.id)).toEqual([2, 3]);
    });
  });
});
