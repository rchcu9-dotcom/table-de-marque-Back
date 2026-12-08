import {
  cleLibelle,
  construireCreneauxPublics,
  EntreeCreneaux,
} from './creneaux-publics';
import { JourStructure } from './structure-commun';

/**
 * Spec planning-repas-j2-conflits-phases-finales (R2) : un repas d'une équipe
 * connue chevauchant un match dont les équipes ne sont pas encore déterminées
 * est marqué « horaire incertain ».
 */
const J2: JourStructure = {
  code: 'J2',
  numero: 2,
  date: '2027-05-30',
  libelle: 'Dimanche',
  heureDebut: '08:00',
  heureFin: '17:00',
  typeJournee: '5V5',
};

/** Heure de Paris (UTC+2 fin mai). */
const paris = (hhmm: string) => new Date(`2027-05-30T${hhmm}:00+02:00`);

function entree(over: Partial<EntreeCreneaux> = {}): EntreeCreneaux {
  return {
    publie: true,
    jours: [J2],
    creneaux: [
      {
        id: 1,
        activiteId: 7,
        date: new Date('2027-05-30T00:00:00Z'),
        heureDebut: paris('11:20'),
        dureeMin: 40,
        equipeId: 3,
        equipeLabel: null,
      },
      {
        id: 2,
        activiteId: 7,
        date: new Date('2027-05-30T00:00:00Z'),
        heureDebut: paris('09:00'),
        dureeMin: 40,
        equipeId: 17,
        equipeLabel: null,
      },
      {
        id: 3,
        activiteId: 7,
        date: new Date('2027-05-30T00:00:00Z'),
        heureDebut: paris('11:20'),
        dureeMin: 40,
        equipeId: null,
        equipeLabel: '1er Groupe Poule A',
      },
    ],
    activites: new Map([[7, 'Repas']]),
    nomParEquipeId: new Map([
      [3, 'Champigny'],
      [17, 'Dammarie'],
    ]),
    resolutionParLibelle: new Map(),
    legacy: null,
    matchsEnAttente: [{ debut: paris('11:02'), fin: paris('11:35') }],
    ...over,
  };
}

/**
 * Spec ux-libelles-placeholders-groupes-statuts — Arch D3 : le mot « Groupe » est ignoré dans la clé
 * de résolution, pour que les libellés écrits avant la spec (« 1er Groupe Poule A ») et ceux de la
 * nouvelle génération (« 1er Poule A ») se correspondent.
 */
describe('cleLibelle — anciens et nouveaux libellés', () => {
  it('« 1er Groupe Poule A » et « 1er Poule A » ont la même clé', () => {
    expect(cleLibelle('1er Groupe Poule A')).toBe(cleLibelle('1er Poule A'));
    expect(cleLibelle('Vainqueur Groupe Demi 1')).toBe(
      cleLibelle('Vainqueur Demi 1'),
    );
  });

  it('casse et espaces neutralisés', () => {
    expect(cleLibelle('  1ER   groupe  POULE a ')).toBe('1er poule a');
  });

  it('libellés différents : clés différentes', () => {
    expect(cleLibelle('1er Poule A')).not.toBe(cleLibelle('2e Poule A'));
    expect(cleLibelle('Vainqueur Demi 1')).not.toBe(
      cleLibelle('Perdant Demi 1'),
    );
  });

  it('ne retire pas « groupe » au milieu d’un mot', () => {
    expect(cleLibelle('Regroupe A')).toBe('regroupe a');
  });

  it('un créneau à l’ancien libellé est résolu par un slot au nouveau libellé', () => {
    const out = construireCreneauxPublics(
      entree({
        matchsEnAttente: [],
        resolutionParLibelle: new Map([
          [cleLibelle('1er Poule A'), { equipeId: 3, nom: 'Champigny' }],
        ]),
      }),
    );
    const c3 = out.find((c) => c.id === 3)!;
    expect(c3.equipeId).toBe(3);
    expect(c3.equipeNom).toBe('Champigny');
  });

  it('et inversement (créneau au nouveau libellé, slot à l’ancien)', () => {
    const base = entree({ matchsEnAttente: [] });
    const out = construireCreneauxPublics({
      ...base,
      creneaux: base.creneaux.map((c) =>
        c.id === 3 ? { ...c, equipeLabel: '1er Poule A' } : c,
      ),
      resolutionParLibelle: new Map([
        [cleLibelle('1er Groupe Poule A'), { equipeId: 17, nom: 'Dammarie' }],
      ]),
    });
    expect(out.find((c) => c.id === 3)?.equipeNom).toBe('Dammarie');
  });
});

describe('construireCreneauxPublics — horaire incertain (R2)', () => {
  it('marque le créneau d’une équipe connue qui chevauche un match à placeholder', () => {
    const out = construireCreneauxPublics(entree());
    const parId = new Map(out.map((c) => [c.id, c]));
    expect(parId.get(1)?.horaireIncertain).toBe(true);
    expect(parId.get(2)?.horaireIncertain).toBeUndefined();
  });

  it('ne marque pas un créneau rattaché à une place (il suit déjà la place)', () => {
    const out = construireCreneauxPublics(entree());
    expect(out.find((c) => c.id === 3)?.horaireIncertain).toBeUndefined();
  });

  it('ne marque rien quand tous les matchs sont résolus', () => {
    const out = construireCreneauxPublics(entree({ matchsEnAttente: [] }));
    expect(out.some((c) => c.horaireIncertain)).toBe(false);
  });

  it('un match qui finit exactement au début du créneau ne compte pas', () => {
    const out = construireCreneauxPublics(
      entree({
        matchsEnAttente: [{ debut: paris('10:47'), fin: paris('11:20') }],
      }),
    );
    expect(out.find((c) => c.id === 1)?.horaireIncertain).toBeUndefined();
  });
});
