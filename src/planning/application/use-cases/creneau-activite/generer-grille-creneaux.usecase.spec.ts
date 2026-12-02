import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  verrouAutorise,
  verrouRefuse,
} from '../../../../../test/support/edition-verrou.mock';
import { GenererGrilleCreneauxUseCase } from './generer-grille-creneaux.usecase';
import { ActiviteCatalogue } from '../../../domain/entities/activite-catalogue.entity';
import { InscEditionJour } from '../../../domain/entities/inscription-edition-jour.entity';
import { CreneauActiviteStatut } from '../../../domain/enums/creneau-activite-statut.enum';
import { makeCreneauActivite } from '../../services/__fixtures__/planning.fixtures';

const a = (hhmm: string, jour = '2027-05-14') => new Date(`${jour}T${hhmm}:00.000Z`);
const iso = (hhmm: string, jour = '2027-05-14') => a(hhmm, jour).toISOString();
const hh = (s: string) => s.slice(11, 16);

const REPAS = new ActiviteCatalogue(10, 2, 'Repas', 40, 3, new Date());
const CHALLENGE = new ActiviteCatalogue(11, 2, 'Challenge', 40, 1, new Date());
const J1 = new InscEditionJour(5, 2, 1, new Date('2027-05-14T00:00:00.000Z'), a('07:00'), a('19:00'), '5V5');
const J2 = new InscEditionJour(6, 2, 2, new Date('2027-05-15T00:00:00.000Z'), a('07:00', '2027-05-15'), a('19:00', '2027-05-15'), '3V3');

function make(existants = [] as ReturnType<typeof makeCreneauActivite>[], verrou = verrouAutorise()) {
  const creneaux = {
    findByEdition: jest.fn().mockResolvedValue(existants),
    remplacerGrille: jest.fn().mockImplementation(async (_e, cible, supprimer, data) => ({
      supprimes: supprimer ? 2 : 0,
      crees: data.map((d: { heureDebut: Date }, i: number) =>
        makeCreneauActivite({ id: 100 + i, editionId: 2, activiteId: cible.activiteId, heureDebut: d.heureDebut }),
      ),
    })),
  };
  const activites = { findByEdition: jest.fn().mockResolvedValue([REPAS, CHALLENGE]) };
  const jours = { findByEdition: jest.fn().mockResolvedValue([J1, J2]) };
  const parametres = { execute: jest.fn().mockResolvedValue({ nbPlacesMax: 12 }) };
  const useCase = new GenererGrilleCreneauxUseCase(
    creneaux as any,
    activites as any,
    jours as any,
    parametres as any,
    verrou as any,
  );
  return { useCase, creneaux, parametres, verrou };
}

const existant = (id: number, hhmm: string, over: Record<string, unknown> = {}) =>
  makeCreneauActivite({
    id,
    editionId: 2,
    activiteId: 10,
    date: new Date('2027-05-14T00:00:00.000Z'),
    heureDebut: a(hhmm),
    dureeMin: 40,
    ...over,
  });

describe('GenererGrilleCreneauxUseCase', () => {
  describe('apercu', () => {
    it('critère 1 : valeurs par défaut de l’activité et de l’édition (capacité 3, 40 min, 12 créneaux)', async () => {
      const { useCase, creneaux, parametres, verrou } = make();
      const r = await useCase.apercu(2, { activiteId: 10, jourId: 5, heureDebut: iso('11:20'), decalageMin: 5 });
      expect(parametres.execute).toHaveBeenCalledWith(2);
      expect(r.parametres).toEqual({
        capacite: 3,
        decalageMin: 5,
        dureeMin: 40,
        plages: [{ debut: iso('11:20'), nbCreneaux: 12 }],
      });
      expect(r.creneaux.map((c) => hh(c.debut))).toEqual([
        '11:20', '11:25', '11:30', '12:00', '12:05', '12:10',
        '12:40', '12:45', '12:50', '13:20', '13:25', '13:30',
      ]);
      expect(r).toMatchObject({ activiteId: 10, jourId: 5, date: '2027-05-14', nbHorsJournee: 0, nbChevauchements: 0 });
      // Lecture seule : pas de verrou, aucune écriture.
      expect(verrou.assertFormuleSportiveModifiable).not.toHaveBeenCalled();
      expect(creneaux.remplacerGrille).not.toHaveBeenCalled();
    });

    it('critère 2 : plages explicites, le nombre par défaut n’est pas lu', async () => {
      const { useCase, parametres } = make();
      const r = await useCase.apercu(2, {
        activiteId: 11,
        jourId: 5,
        plages: [
          { debut: iso('09:30'), nbCreneaux: 2 },
          { debut: iso('14:30'), nbCreneaux: 10 },
        ],
      });
      expect(parametres.execute).not.toHaveBeenCalled();
      expect(r.creneaux.map((c) => hh(c.debut))).toEqual([
        '09:30', '10:10', '14:30', '15:10', '15:50', '16:30', '17:10', '17:50', '18:30', '19:10', '19:50', '20:30',
      ]);
      // Jour J1 jusqu'à 19:00 : 18:30 (fin 19:10), 19:10, 19:50 et 20:30 sont hors journée.
      expect(r.nbHorsJournee).toBe(4);
    });

    it('paramètres explicites prioritaires sur ceux de l’activité', async () => {
      const { useCase } = make();
      const r = await useCase.apercu(2, {
        activiteId: 10,
        jourId: 5,
        heureDebut: iso('12:00'),
        nbCreneaux: 4,
        capacite: 2,
        decalageMin: 10,
        dureeMin: 30,
      });
      expect(r.parametres).toMatchObject({ capacite: 2, decalageMin: 10, dureeMin: 30 });
      expect(r.creneaux.map((c) => hh(c.debut))).toEqual(['12:00', '12:10', '12:30', '12:40']);
      expect(hh(r.creneaux[0].fin)).toBe('12:30');
    });

    it('chevauchements : même activité et même jour seulement', async () => {
      const { useCase } = make([
        existant(1, '11:30'), // repas J1 : chevauche
        existant(2, '11:30', { activiteId: 11 }), // challenge : ignoré
        existant(3, '11:30', { date: new Date('2027-05-15T00:00:00.000Z'), heureDebut: a('11:30', '2027-05-15') }), // J2 : ignoré
      ]);
      const r = await useCase.apercu(2, { activiteId: 10, jourId: 5, heureDebut: iso('11:20'), nbCreneaux: 3 });
      expect(r.creneaux.map((c) => c.chevauche)).toEqual([[1], [1], [1]]);
      expect(r.nbChevauchements).toBe(3);
      expect(r.nbConfirmesConserves).toBe(0);
      expect(r.nbLibresRemplaces).toBe(0);
    });

    it('mode remplacer : les LIBRE remplacés ne comptent plus, les CONFIRME si', async () => {
      const { useCase } = make([
        existant(1, '11:20'),
        existant(2, '12:00'),
        existant(3, '11:25', { statut: CreneauActiviteStatut.CONFIRME, equipeId: 4 }),
      ]);
      const r = await useCase.apercu(2, {
        activiteId: 10,
        jourId: 5,
        heureDebut: iso('11:20'),
        nbCreneaux: 3,
        remplacerLibres: true,
      });
      expect(r.creneaux.flatMap((c) => c.chevauche)).toEqual([3, 3, 3]);
      expect(r.nbLibresRemplaces).toBe(2);
      expect(r.nbConfirmesConserves).toBe(1);
    });

    it.each([
      [{ activiteId: 99, jourId: 5, heureDebut: iso('11:20') }, 'Activité 99'],
      [{ activiteId: 10, jourId: 99, heureDebut: iso('11:20') }, 'Jour 99'],
    ])('404 si l’activité ou le jour n’appartient pas à l’édition (%j)', async (dto, message) => {
      const { useCase } = make();
      await expect(useCase.apercu(2, dto)).rejects.toThrow(NotFoundException);
      await expect(useCase.apercu(2, dto)).rejects.toThrow(message);
    });

    it('400 : sans plages ni heure de début, total incohérent, paramètres hors bornes', async () => {
      const { useCase } = make();
      await expect(useCase.apercu(2, { activiteId: 10, jourId: 5 })).rejects.toThrow(
        "L'heure de début est obligatoire sans plages.",
      );
      await expect(
        useCase.apercu(2, {
          activiteId: 10,
          jourId: 5,
          nbCreneaux: 12,
          plages: [{ debut: iso('09:30'), nbCreneaux: 2 }],
        }),
      ).rejects.toThrow('diffère du total des plages (2)');
      await expect(
        useCase.apercu(2, { activiteId: 10, jourId: 5, heureDebut: iso('09:30'), nbCreneaux: 150, capacite: 1, plages: [
          { debut: iso('09:30'), nbCreneaux: 150 },
          { debut: iso('14:30'), nbCreneaux: 60 },
        ] } as any),
      ).rejects.toThrow(BadRequestException);
    });

    it('une erreur inattendue n’est pas convertie en 400', async () => {
      const { useCase, creneaux } = make();
      creneaux.findByEdition.mockRejectedValue(new Error('MySQL down'));
      await expect(
        useCase.apercu(2, { activiteId: 10, jourId: 5, heureDebut: iso('11:20') }),
      ).rejects.toThrow('MySQL down');
    });
  });

  describe('executer', () => {
    it('crée exactement les créneaux de l’aperçu, à la date du jour, avec la durée résolue', async () => {
      const { useCase, creneaux, verrou } = make();
      const dto = { activiteId: 10, jourId: 5, heureDebut: iso('11:20'), decalageMin: 5 };
      const apercu = await useCase.apercu(2, dto);
      const r = await useCase.executer(2, dto);

      expect(verrou.assertFormuleSportiveModifiable).toHaveBeenCalledWith(2);
      const [editionId, cible, supprimer, data] = creneaux.remplacerGrille.mock.calls[0];
      expect(editionId).toBe(2);
      expect(cible).toEqual({ activiteId: 10, date: J1.date });
      expect(supprimer).toBe(false);
      expect(data).toHaveLength(12);
      expect(data[0]).toEqual({ activiteId: 10, date: J1.date, heureDebut: a('11:20'), dureeMin: 40 });
      expect(data.map((d: { heureDebut: Date }) => d.heureDebut.toISOString())).toEqual(
        apercu.creneaux.map((c) => c.debut),
      );
      expect(r.crees).toHaveLength(12);
      expect(r.supprimes).toBe(0);
      expect(r.creneaux).toEqual(apercu.creneaux);
    });

    it('critère 3 : mode remplacer transmis au repository (LIBRE de l’activité et du jour)', async () => {
      const { useCase, creneaux } = make([existant(1, '11:20'), existant(2, '12:00')]);
      const r = await useCase.executer(2, {
        activiteId: 10,
        jourId: 5,
        heureDebut: iso('11:20'),
        nbCreneaux: 3,
        remplacerLibres: true,
      });
      expect(creneaux.remplacerGrille).toHaveBeenCalledWith(2, { activiteId: 10, date: J1.date }, true, expect.any(Array));
      expect(r.supprimes).toBe(2);
      expect(r.nbLibresRemplaces).toBe(2);
    });

    it('critère 4 : formule figée → 409, aucune lecture ni écriture', async () => {
      const { useCase, creneaux } = make([], verrouRefuse('La formule sportive n’est plus modifiable'));
      await expect(
        useCase.executer(2, { activiteId: 10, jourId: 5, heureDebut: iso('11:20') }),
      ).rejects.toThrow(ConflictException);
      expect(creneaux.findByEdition).not.toHaveBeenCalled();
      expect(creneaux.remplacerGrille).not.toHaveBeenCalled();
    });

    it('paramètres invalides : 400 sans écriture', async () => {
      const { useCase, creneaux } = make();
      await expect(
        useCase.executer(2, { activiteId: 10, jourId: 5, heureDebut: iso('11:20'), capacite: 0 }),
      ).rejects.toThrow(BadRequestException);
      expect(creneaux.remplacerGrille).not.toHaveBeenCalled();
    });
  });
});
