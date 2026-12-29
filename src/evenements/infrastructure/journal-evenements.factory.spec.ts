import {
  a,
  ENV_WEBHOOK,
  makeLigne,
  makePrismaMemoire,
  poserEnv,
} from '../__fixtures__/evenements.memoire';
import type { NouvelEvenement } from '../domain/evenement-match';
import { JournalEvenementsFactory } from './journal-evenements.factory';

const CHRONO = [
  makeLigne({ id: 1, type: 'CHRONO_DEMARRE', survenuAt: a(0) }),
  // Autre match : ne doit pas servir au calcul.
  makeLigne({ id: 2, numMatch: 13, survenuAt: a(1000) }),
  makeLigne({
    id: 3,
    type: 'CHRONO_ARRETE',
    survenuAt: a(300),
    tempsJeuSecondes: 300,
  }),
  makeLigne({
    id: 4,
    numMatch: 13,
    type: 'CHRONO_ARRETE',
    survenuAt: a(1300),
    tempsJeuSecondes: 300,
  }),
];
const score = { equipe1: 2, equipe2: 1 };
const but = (
  type: 'BUT_AJOUTE' | 'BUT_MODIFIE' | 'BUT_SUPPRIME',
  over: Partial<{
    buteurId: number;
    assistIds: number[];
    tempsJeuSecondes: number;
  }> = {},
): NouvelEvenement => ({
  type,
  numMatch: 12,
  score,
  but: {
    id: 87,
    equipeId: 4,
    buteurId: 101,
    assistIds: [103, 102],
    tempsJeuSecondes: 298,
    ...over,
  },
});

describe('JournalEvenementsFactory', () => {
  beforeEach(() => poserEnv());
  afterAll(() => poserEnv());

  async function enregistrer(...evenements: NouvelEvenement[]) {
    const { prisma, lignes } = makePrismaMemoire(CHRONO);
    const journal = new JournalEvenementsFactory().sur(prisma as any);
    for (const e of evenements) await journal.enregistrer(e);
    return lignes.slice(CHRONO.length);
  }

  it('but : heure réelle du chrono de CE match, score et numéros de maillot figés', async () => {
    const [ligne] = await enregistrer(but('BUT_AJOUTE'));

    expect(ligne).toMatchObject({
      numMatch: 12,
      type: 'BUT_AJOUTE',
      survenuAt: a(298),
      precisionHeure: 'CHRONO',
      tempsJeuSecondes: 298,
      score1: 2,
      score2: 1,
    });
    expect(JSON.parse(ligne.actionJson!)).toStrictEqual({
      ref: 'but:87',
      equipeId: 4,
      numeroJoueur: 9,
      numerosAssists: [17, 11],
    });
  });

  it('critère 6 : ajout, correction et suppression gardent le même ref ; l’heure est recalculée', async () => {
    const lignes = await enregistrer(
      but('BUT_AJOUTE'),
      but('BUT_MODIFIE', { tempsJeuSecondes: 100, buteurId: 102 }),
      but('BUT_SUPPRIME', { tempsJeuSecondes: 100, buteurId: 102 }),
    );
    const actions = lignes.map((l) => JSON.parse(l.actionJson!));

    expect(actions.map((x) => x.ref)).toEqual(['but:87', 'but:87', 'but:87']);
    expect(actions.map((x) => x.numeroJoueur)).toEqual([9, 11, 11]);
    expect(lignes.map((l) => l.survenuAt)).toEqual([a(298), a(100), a(100)]);
  });

  it('joueur introuvable : numéro null, passeur inconnu omis', async () => {
    const [ligne] = await enregistrer(
      but('BUT_AJOUTE', { buteurId: 999, assistIds: [998] }),
    );
    expect(JSON.parse(ligne.actionJson!)).toMatchObject({
      numeroJoueur: null,
      numerosAssists: [],
    });
  });

  it('temps hors de tout segment : heure d’enregistrement et SAISIE', async () => {
    const [ligne] = await enregistrer(
      but('BUT_AJOUTE', { tempsJeuSecondes: 900 }),
    );
    expect(ligne.precisionHeure).toBe('SAISIE');
    expect(ligne.survenuAt).toEqual(ligne.enregistreAt);
  });

  it('saisie chrono en marche : but daté dans la période en cours, puis correction après l’arrêt', async () => {
    jest.useFakeTimers({ now: a(360) });
    try {
      const { prisma, lignes } = makePrismaMemoire([CHRONO[0]]);
      const journal = new JournalEvenementsFactory().sur(prisma as any);
      await journal.enregistrer(but('BUT_AJOUTE'));
      await journal.enregistrer({
        type: 'CHRONO_ARRETE',
        numMatch: 12,
        score,
        survenuAt: a(360),
        tempsJeuSecondes: 360,
      });
      await journal.enregistrer(but('BUT_MODIFIE', { buteurId: 102 }));
      await journal.enregistrer(but('BUT_AJOUTE', { tempsJeuSecondes: 361 }));

      const [, ajout, arret, correction, tropTard] = lignes;
      expect(ajout).toMatchObject({
        survenuAt: a(298),
        precisionHeure: 'CHRONO',
        enregistreAt: a(360),
      });
      expect(ajout.id).toBeLessThan(arret.id);
      expect(correction).toMatchObject({
        survenuAt: a(298),
        precisionHeure: 'CHRONO',
      });
      expect(tropTard.precisionHeure).toBe('SAISIE');
    } finally {
      jest.useRealTimers();
    }
  });

  it('pénalité : type et durée, sans passeurs', async () => {
    const [ligne] = await enregistrer({
      type: 'PENALITE_AJOUTEE',
      numMatch: 12,
      score,
      penalite: {
        id: 5,
        equipeId: 4,
        joueurId: 102,
        typePenaliteCode: 'mineure',
        dureeSecondes: 60,
        tempsJeuSecondes: 120,
      },
    });
    expect(ligne).toMatchObject({
      survenuAt: a(120),
      precisionHeure: 'CHRONO',
      tempsJeuSecondes: 120,
    });
    expect(JSON.parse(ligne.actionJson!)).toStrictEqual({
      ref: 'penalite:5',
      equipeId: 4,
      numeroJoueur: 11,
      typePenaliteCode: 'mineure',
      dureeSecondes: 60,
    });
  });

  it('événement direct : heure du geste, sans action', async () => {
    const [ligne] = await enregistrer({
      type: 'MATCH_ANNONCE',
      numMatch: 12,
      score,
      survenuAt: a(-60),
      tempsJeuSecondes: null,
    });
    expect(ligne).toMatchObject({
      survenuAt: a(-60),
      precisionHeure: 'DIRECT',
      tempsJeuSecondes: null,
      actionJson: null,
    });
  });

  it('critère 13 : webhook inactif, l’événement n’est jamais à envoyer', async () => {
    const [ligne] = await enregistrer(but('BUT_AJOUTE'));
    expect(ligne).toMatchObject({ envoiStatut: null, envoiProchaineAt: null });
  });

  it('webhook actif : à envoyer tout de suite', async () => {
    poserEnv(ENV_WEBHOOK);
    const [ligne] = await enregistrer(but('BUT_AJOUTE'));
    expect(ligne.envoiStatut).toBe('EN_ATTENTE');
    expect(ligne.envoiProchaineAt).toEqual(ligne.enregistreAt);
  });
});
