/**
 * Test « golden » de la grille de créneaux (spec planning-generation-grille-
 * creneaux-activite, critères 1 à 3 ; étape 8 de l'Arch, en version hors ligne) :
 * régénérer les grilles repas J1, repas J2 et challenge J1 de l'édition 2027
 * redonne, instant pour instant, les 36 créneaux posés en prod le 2026-11-21.
 *
 * Données recopiées du dump de prod (non versionné)
 * back/scripts/prod-bascule/out/dump-complet-rchcu11_tournoi-source-copie-vers-test-2026-11-21T19-27-31-877Z.sql :
 * planning_activites_catalogue, insc_edition_jours et planning_creneaux_activite de
 * l'édition 2. Les heures y sont des instants UTC (11:20 CEST = 09:20Z).
 */
import { BadRequestException } from '@nestjs/common';
import { verrouAutorise } from '../../../../../test/support/edition-verrou.mock';
import { GenererGrilleCreneauxUseCase } from './generer-grille-creneaux.usecase';
import { ActiviteCatalogue } from '../../../domain/entities/activite-catalogue.entity';
import { CreneauActivite } from '../../../domain/entities/creneau-activite.entity';
import { InscEditionJour } from '../../../domain/entities/inscription-edition-jour.entity';
import { CreneauActiviteStatut } from '../../../domain/enums/creneau-activite-statut.enum';
import * as grilleDomaine from '../../../domain/services/grille-creneaux';

// planning_activites_catalogue (édition 2)
const REPAS = new ActiviteCatalogue(
  1,
  2,
  'Repas',
  40,
  3,
  new Date('2026-10-30T08:38:25.600Z'),
);
const CHALLENGE = new ActiviteCatalogue(
  2,
  2,
  'Challenge',
  40,
  1,
  new Date('2026-10-30T08:38:25.613Z'),
);

// insc_edition_jours (édition 2) : J1 09:00–21:35 CEST, J2 08:00–17:00 CEST.
const J1 = new InscEditionJour(
  1,
  2,
  1,
  new Date('2027-05-29T00:00:00.000Z'),
  new Date('2027-05-29T07:00:00.000Z'),
  new Date('2027-05-29T19:35:00.000Z'),
  '5V5',
);
const J2 = new InscEditionJour(
  2,
  2,
  2,
  new Date('2027-05-30T00:00:00.000Z'),
  new Date('2027-05-30T06:00:00.000Z'),
  new Date('2027-05-30T15:00:00.000Z'),
  '5V5',
);

// planning_creneaux_activite (édition 2), ids 1 à 36, tous LIBRE et de 40 min.
const REPAS_HEURES = [
  '09:20',
  '09:25',
  '09:30',
  '10:00',
  '10:05',
  '10:10',
  '10:40',
  '10:45',
  '10:50',
  '11:20',
  '11:25',
  '11:30',
];
const CHALLENGE_J1_HEURES = [
  '07:30',
  '08:10',
  '12:30',
  '13:10',
  '13:50',
  '14:30',
  '15:10',
  '15:50',
  '16:30',
  '17:10',
  '17:50',
  '18:30',
];

const instant = (jour: string, hhmm: string) => `${jour}T${hhmm}:00.000Z`;
const ligne = (id: number, activiteId: number, jour: string, hhmm: string) =>
  new CreneauActivite(
    id,
    2,
    activiteId,
    new Date(`${jour}T00:00:00.000Z`),
    new Date(instant(jour, hhmm)),
    40,
    null,
    null,
    CreneauActiviteStatut.LIBRE,
    new Date('2026-11-21T18:41:01.000Z'),
  );

const PROD: CreneauActivite[] = [
  ...REPAS_HEURES.map((h, i) => ligne(1 + i, 1, '2027-05-29', h)),
  ...REPAS_HEURES.map((h, i) => ligne(13 + i, 1, '2027-05-30', h)),
  ...CHALLENGE_J1_HEURES.map((h, i) => ligne(25 + i, 2, '2027-05-29', h)),
];

const prodDe = (activiteId: number, jour: string) =>
  PROD.filter(
    (c) => c.activiteId === activiteId && c.date.toISOString().startsWith(jour),
  );

function make(existants: CreneauActivite[] = PROD) {
  const creneaux = {
    findByEdition: jest.fn().mockResolvedValue(existants),
    remplacerGrille: jest
      .fn()
      .mockImplementation(
        async (_e, _cible, supprimer: boolean, data: unknown[]) => ({
          supprimes: supprimer ? 12 : 0,
          crees: data,
        }),
      ),
  };
  const useCase = new GenererGrilleCreneauxUseCase(
    creneaux as any,
    { findByEdition: jest.fn().mockResolvedValue([REPAS, CHALLENGE]) } as any,
    { findByEdition: jest.fn().mockResolvedValue([J1, J2]) } as any,
    // nbPlacesMax de l'édition 2027 : 12 équipes.
    { execute: jest.fn().mockResolvedValue({ nbPlacesMax: 12 }) } as any,
    verrouAutorise() as any,
  );
  return { useCase, creneaux };
}

// Saisies de l'organisateur, telles que l'écran les envoie (11:20 CEST → 09:20Z).
const DTO_REPAS = (jourId: number, jour: string) => ({
  activiteId: 1,
  jourId,
  heureDebut: instant(jour, '09:20'),
  decalageMin: 5,
});
const DTO_CHALLENGE_J1 = {
  activiteId: 2,
  jourId: 1,
  plages: [
    { debut: instant('2027-05-29', '07:30'), nbCreneaux: 2 },
    { debut: instant('2027-05-29', '12:30'), nbCreneaux: 10 },
  ],
};

describe('Golden — grilles de créneaux 2027 régénérées à l’identique de la prod', () => {
  it.each([
    ['repas J1 (critère 1)', DTO_REPAS(1, '2027-05-29'), 1, '2027-05-29'],
    ['repas J2', DTO_REPAS(2, '2027-05-30'), 1, '2027-05-30'],
    ['challenge J1 (critère 2)', DTO_CHALLENGE_J1, 2, '2027-05-29'],
  ] as const)(
    '%s : 12 créneaux aux instants de la prod, 40 min, valeurs par défaut du catalogue',
    async (_nom, dto, activiteId, jour) => {
      const { useCase } = make([]);
      const r = await useCase.apercu(2, dto);
      const attendus = prodDe(activiteId, jour);
      expect(r.creneaux).toHaveLength(12);
      expect(r.creneaux.map((c) => c.debut)).toEqual(
        attendus.map((c) => c.heureDebut.toISOString()),
      );
      expect(
        r.creneaux.map((c) => Date.parse(c.fin) - Date.parse(c.debut)),
      ).toEqual(Array(12).fill(40 * 60_000));
      expect(r.parametres.capacite).toBe(activiteId === 1 ? 3 : 1);
      expect(r.parametres.dureeMin).toBe(40);
      expect(r.date).toBe(jour);
      // Toutes les grilles de prod tiennent dans la plage horaire de leur jour.
      expect(r.nbHorsJournee).toBe(0);
    },
  );

  it('repas J1 sans « remplacer » : chaque créneau chevauche son jumeau de prod (ids 1 à 12), rien d’autre', async () => {
    const { useCase } = make();
    const r = await useCase.apercu(2, DTO_REPAS(1, '2027-05-29'));
    expect(r.nbChevauchements).toBe(12);
    // Groupes de 3 places décalées de 5 min sur 40 min : chaque créneau recouvre
    // les 3 places de son groupe, jamais le repas J2 ni le challenge J1.
    for (const c of r.creneaux) {
      expect(c.chevauche.every((id) => id >= 1 && id <= 12)).toBe(true);
      expect(c.chevauche).toContain(c.index + 1);
    }
    expect(r.nbLibresRemplaces).toBe(0);
  });

  it('critère 3 — repas J1 en mode « remplacer » : 12 libres remplacés, aucun chevauchement, aucun confirmé', async () => {
    const { useCase } = make();
    const r = await useCase.apercu(2, {
      ...DTO_REPAS(1, '2027-05-29'),
      remplacerLibres: true,
    });
    expect(r).toMatchObject({
      nbLibresRemplaces: 12,
      nbConfirmesConserves: 0,
      nbChevauchements: 0,
    });
  });

  it('critère 3 — un confirmé de prod reste compté dans les chevauchements en mode « remplacer »', async () => {
    const confirme = Object.assign(Object.create(CreneauActivite.prototype), {
      ...prodDe(1, '2027-05-29')[0],
      statut: CreneauActiviteStatut.CONFIRME,
      equipeId: 7,
      equipeLabel: 'Neuilly',
    }) as CreneauActivite;
    const { useCase } = make([
      confirme,
      ...PROD.filter((c) => c.id !== confirme.id),
    ]);
    const r = await useCase.apercu(2, {
      ...DTO_REPAS(1, '2027-05-29'),
      remplacerLibres: true,
    });
    expect(r.nbLibresRemplaces).toBe(11);
    expect(r.nbConfirmesConserves).toBe(1);
    expect(
      r.creneaux.filter((c) => c.chevauche.includes(1)).map((c) => c.index),
    ).toEqual([0, 1, 2]);
  });

  it('écriture repas J1 en « remplacer » : cible (activité 1, 29/05), suppression des libres, données identiques à la prod', async () => {
    const { useCase, creneaux } = make();
    const r = await useCase.executer(2, {
      ...DTO_REPAS(1, '2027-05-29'),
      remplacerLibres: true,
    });
    expect(creneaux.remplacerGrille).toHaveBeenCalledTimes(1);
    const [editionId, cible, supprimer, data] =
      creneaux.remplacerGrille.mock.calls[0];
    expect(editionId).toBe(2);
    expect(cible).toEqual({ activiteId: 1, date: J1.date });
    expect(supprimer).toBe(true);
    expect(data).toEqual(
      prodDe(1, '2027-05-29').map((c) => ({
        activiteId: c.activiteId,
        date: c.date,
        heureDebut: c.heureDebut,
        dureeMin: c.dureeMin,
      })),
    );
    expect(r.supprimes).toBe(12);
  });

  it('une erreur inattendue du calcul n’est pas convertie en 400', async () => {
    const spy = jest
      .spyOn(grilleDomaine, 'calculerGrille')
      .mockImplementation(() => {
        throw new TypeError('panne');
      });
    try {
      const promesse = make().useCase.apercu(2, DTO_REPAS(1, '2027-05-29'));
      await expect(promesse).rejects.toBeInstanceOf(TypeError);
      await expect(promesse).rejects.not.toBeInstanceOf(BadRequestException);
    } finally {
      spy.mockRestore();
    }
  });
});
