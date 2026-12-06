import {
  ATELIER_ID,
  ATELIERS_CHAMP,
  ATELIERS_GARDIEN,
  AtelierJ1,
  PerfsChallengeTa,
  atelierSaisi,
  ateliersDuPoste,
  estGardien,
  progressionJoueur,
} from '@/domain/challenge/services/atelier-saisi';
import { TA_JOUEUR_PERFS_VIDES } from '@/planning/domain/saison/synchro-joueurs';

/** Ligne telle que créée par la génération des joueurs 2027 (TA_JOUEUR_PERFS_VIDES, tirs NULL). */
const vierge = (POSITION: string | null = 'A'): PerfsChallengeTa => ({
  POSITION,
  TIME_VITESSE: TA_JOUEUR_PERFS_VIDES.timeVitesse,
  TIME_SLALOM: TA_JOUEUR_PERFS_VIDES.timeSlalom,
  TIR1: null,
  TIR2: null,
  TIR3: null,
  GARDIEN_TIME_VITESSE: TA_JOUEUR_PERFS_VIDES.gardienTimeVitesse,
  GARDIEN_TIME_ATELIER: TA_JOUEUR_PERFS_VIDES.gardienTimeAtelier,
});

const saisis = (row: PerfsChallengeTa): AtelierJ1[] =>
  [...ATELIERS_CHAMP, ...ATELIERS_GARDIEN].filter((a) => atelierSaisi(row, a));

describe('atelier-saisi — règle « non saisi ≠ 0 »', () => {
  describe('estGardien / ateliersDuPoste', () => {
    it.each([
      ['G', true],
      ['g', true],
      [' G ', true],
      ['A', false],
      ['D', false],
      ['', false],
      [null, false],
    ])('POSITION=%p ⇒ gardien=%p', (POSITION, attendu) => {
      expect(estGardien({ POSITION })).toBe(attendu);
      expect(ateliersDuPoste({ POSITION })).toEqual(
        attendu ? ATELIERS_GARDIEN : ATELIERS_CHAMP,
      );
    });

    it('ATELIER_ID correspond aux ids des ateliers MySQL', () => {
      expect(ATELIER_ID).toEqual({
        vitesse: 'atelier-vitesse',
        tir: 'atelier-tir',
        glisse: 'atelier-glisse',
        gardien_vitesse: 'atelier-gardien-vitesse',
        gardien_arret: 'atelier-gardien-arret',
      });
    });
  });

  describe('joueur de champ', () => {
    it('ligne vierge (TA_JOUEUR_PERFS_VIDES + tirs NULL) ⇒ aucun atelier saisi', () => {
      expect(saisis(vierge())).toEqual([]);
    });

    it('colonnes NULL partout ⇒ aucun atelier saisi', () => {
      const row: PerfsChallengeTa = {
        POSITION: 'D',
        TIME_VITESSE: null,
        TIME_SLALOM: null,
        TIR1: null,
        TIR2: null,
        TIR3: null,
        GARDIEN_TIME_VITESSE: null,
        GARDIEN_TIME_ATELIER: null,
      };
      expect(saisis(row)).toEqual([]);
    });

    it('vitesse seule (CA2) ⇒ uniquement vitesse', () => {
      expect(saisis({ ...vierge(), TIME_VITESSE: 7123 })).toEqual(['vitesse']);
    });

    it('temps négatif ⇒ non saisi', () => {
      expect(atelierSaisi({ ...vierge(), TIME_VITESSE: -1 }, 'vitesse')).toBe(false);
      expect(atelierSaisi({ ...vierge(), TIME_SLALOM: -1 }, 'glisse')).toBe(false);
    });

    it('glisse : TIME_SLALOM > 0 ⇒ saisie', () => {
      expect(saisis({ ...vierge(), TIME_SLALOM: 25000 })).toEqual(['glisse']);
    });

    it('glisse : NB_PORTES seul ne suffit pas', () => {
      const row = { ...vierge(), NB_PORTES: 3 } as PerfsChallengeTa;
      expect(atelierSaisi(row, 'glisse')).toBe(false);
    });

    it('tir : 3 tirs à 0 (CA3) ⇒ saisi', () => {
      expect(saisis({ ...vierge(), TIR1: 0, TIR2: 0, TIR3: 0 })).toEqual(['tir']);
    });

    it.each([
      [{ TIR1: 2 }],
      [{ TIR2: 0 }],
      [{ TIR3: 3 }],
    ])('tir : un seul tir renseigné %p ⇒ saisi', (tirs) => {
      expect(atelierSaisi({ ...vierge(), ...tirs }, 'tir')).toBe(true);
    });

    it('tir : undefined traité comme NULL', () => {
      const row = {
        ...vierge(),
        TIR1: undefined,
        TIR2: undefined,
        TIR3: undefined,
      } as unknown as PerfsChallengeTa;
      expect(atelierSaisi(row, 'tir')).toBe(false);
    });

    it('les colonnes gardien ne comptent pas pour un joueur de champ', () => {
      const row = { ...vierge('A'), GARDIEN_TIME_VITESSE: 9000, GARDIEN_TIME_ATELIER: 9000 };
      expect(saisis(row)).toEqual([]);
    });

    it('POSITION absente ⇒ traité comme joueur de champ', () => {
      expect(saisis({ ...vierge(null), TIME_VITESSE: 7000 })).toEqual(['vitesse']);
    });
  });

  describe('gardien (CA4 : règle inchangée « temps > 0 »)', () => {
    it('ligne vierge ⇒ rien', () => {
      expect(saisis(vierge('G'))).toEqual([]);
    });

    it('vitesse gardien seule', () => {
      expect(saisis({ ...vierge('G'), GARDIEN_TIME_VITESSE: 8000 })).toEqual([
        'gardien_vitesse',
      ]);
    });

    it('arrêt gardien seul', () => {
      expect(saisis({ ...vierge('G'), GARDIEN_TIME_ATELIER: 30000 })).toEqual([
        'gardien_arret',
      ]);
    });

    it('ateliers de champ toujours false pour un gardien, même renseignés', () => {
      const row = {
        ...vierge('G'),
        TIME_VITESSE: 7000,
        TIME_SLALOM: 20000,
        TIR1: 1,
        TIR2: 1,
        TIR3: 1,
      };
      expect(saisis(row)).toEqual([]);
    });
  });

  describe('progressionJoueur', () => {
    it('vierge ⇒ ni commencé ni complet', () => {
      expect(progressionJoueur(vierge())).toEqual({ aCommence: false, estComplet: false });
      expect(progressionJoueur(vierge('G'))).toEqual({ aCommence: false, estComplet: false });
    });

    it('champ partiel ⇒ commencé, pas complet', () => {
      expect(progressionJoueur({ ...vierge(), TIME_VITESSE: 7000 })).toEqual({
        aCommence: true,
        estComplet: false,
      });
    });

    it('champ complet avec un seul tir renseigné (décision arch n°5)', () => {
      expect(
        progressionJoueur({ ...vierge(), TIME_VITESSE: 7000, TIME_SLALOM: 20000, TIR1: 0 }),
      ).toEqual({ aCommence: true, estComplet: true });
    });

    it('gardien complet = vitesse + arrêt', () => {
      expect(
        progressionJoueur({ ...vierge('G'), GARDIEN_TIME_VITESSE: 8000 }),
      ).toEqual({ aCommence: true, estComplet: false });
      expect(
        progressionJoueur({
          ...vierge('G'),
          GARDIEN_TIME_VITESSE: 8000,
          GARDIEN_TIME_ATELIER: 30000,
        }),
      ).toEqual({ aCommence: true, estComplet: true });
    });
  });
});
