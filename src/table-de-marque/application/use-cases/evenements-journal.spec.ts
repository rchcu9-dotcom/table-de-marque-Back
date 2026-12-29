import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import type { MatchLive } from '../../domain/entities/match-live.entity';
import { MatchLiveEtatService } from '../services/match-live-etat.service';
import {
  makeControleService,
  makeMatchBut,
  makeMatchButRepo,
  makeMatchLive,
  makeMatchLiveRepo,
  makeMatchPenalite,
  makeMatchPenaliteRepo,
  makeReglesService,
  makeStreamService,
  makeTransactionMatch,
} from './__fixtures__/match-live.fixtures';
import { AjouterButUseCase } from './ajouter-but.usecase';
import { AjouterPenaliteUseCase } from './ajouter-penalite.usecase';
import { AnnoncerMatchUseCase } from './annoncer-match.usecase';
import { DemarrerMatchUseCase } from './demarrer-match.usecase';
import { EditerChronoUseCase } from './editer-chrono.usecase';
import { ModifierButUseCase } from './modifier-but.usecase';
import { ModifierPenaliteUseCase } from './modifier-penalite.usecase';
import { PauserMatchUseCase } from './pauser-match.usecase';
import { SupprimerButUseCase } from './supprimer-but.usecase';
import { SupprimerPenaliteUseCase } from './supprimer-penalite.usecase';
import { TerminerMatchUseCase } from './terminer-match.usecase';

// Journal des événements (ADR-009) : critères 1, 2 et 6, pour chaque action.

const { PLANIFIE, ANNONCE, EN_COURS, EN_PAUSE, TERMINE, VALIDE } =
  MatchLiveEtat;
const NOW = new Date('2027-05-15T08:05:00.000Z');
const DEPART = new Date('2027-05-15T08:00:00.000Z');
const BUT = {
  equipeId: 10,
  buteurId: 101,
  assist1Id: 102,
  tempsJeuSecondes: 298,
};
const PENALITE = {
  equipeId: 10,
  joueurId: 101,
  typePenaliteCode: 'mineure',
  tempsJeuDebut: 90,
};

function make(live: MatchLive | null) {
  const matchLive = makeMatchLiveRepo({
    findByNumMatch: jest.fn().mockResolvedValue(live),
    // Score APRÈS l'action, différent de celui de `live`.
    recomputeScore: jest
      .fn()
      .mockResolvedValue(
        makeMatchLive({ etat: EN_PAUSE, score1Cache: 3, score2Cache: 1 }),
      ),
  });
  const ancien = makeMatchBut({ id: 87, buteurId: 101, tempsJeuSecondes: 120 });
  const penalite = makeMatchPenalite({ id: 5, joueurId: 101 });
  const buts = makeMatchButRepo({
    findById: jest.fn().mockResolvedValue(ancien),
    create: jest.fn((p) => Promise.resolve({ ...ancien, ...p })),
    update: jest.fn((_id, p) => Promise.resolve({ ...ancien, ...p })),
  });
  const penalites = makeMatchPenaliteRepo({
    findById: jest.fn().mockResolvedValue(penalite),
    create: jest.fn((p) => Promise.resolve({ ...penalite, ...p })),
    update: jest.fn((_id, p) => Promise.resolve({ ...penalite, ...p })),
  });
  const journal = { enregistrer: jest.fn().mockResolvedValue(undefined) };
  const tx = makeTransactionMatch({ matchLive, buts, penalites, journal });
  const stream = makeStreamService();
  const etats = new MatchLiveEtatService();
  const s = stream as any;
  const l = matchLive as any;
  const regles = makeReglesService() as any;
  const controle = makeControleService() as any;

  const actions: Record<string, () => Promise<unknown>> = {
    MATCH_ANNONCE: () => new AnnoncerMatchUseCase(tx, etats, s).execute(1),
    CHRONO_DEMARRE: () => new DemarrerMatchUseCase(tx, etats, s).execute(1),
    CHRONO_ARRETE: () => new PauserMatchUseCase(tx, etats, s).execute(1),
    MATCH_TERMINE: () => new TerminerMatchUseCase(tx, etats, s).execute(1),
    CHRONO_CORRIGE: () =>
      new EditerChronoUseCase(tx, s).execute(1, { tempsEcouleSecondes: 42 }),
    BUT_AJOUTE: () =>
      new AjouterButUseCase(l, s, regles, controle, tx, {
        signaler: jest.fn(),
      }).execute(1, BUT),
    BUT_MODIFIE: () =>
      new ModifierButUseCase(l, buts as any, s, regles, controle, tx).execute(
        1,
        87,
        BUT,
      ),
    BUT_SUPPRIME: () => new SupprimerButUseCase(s, tx).execute(1, 87),
    PENALITE_AJOUTEE: () =>
      new AjouterPenaliteUseCase(l, s, regles, controle, tx).execute(
        1,
        PENALITE,
      ),
    PENALITE_MODIFIEE: () =>
      new ModifierPenaliteUseCase(
        l,
        penalites as any,
        s,
        regles,
        controle,
        tx,
      ).execute(1, 5, PENALITE),
    PENALITE_SUPPRIMEE: () => new SupprimerPenaliteUseCase(s, tx).execute(1, 5),
  };
  return { actions, journal, stream, matchLive, buts, penalites };
}
const live = (etat: MatchLiveEtat) =>
  makeMatchLive({
    etat,
    tempsEcouleSecondes: 60,
    chronoEnCours: etat === EN_COURS,
    chronoDerniereMajAt: DEPART,
    score1Cache: 2,
    score2Cache: 1,
  });
const direct = (tempsJeuSecondes: number | null) => ({
  survenuAt: NOW,
  tempsJeuSecondes,
  score: { equipe1: 2, equipe2: 1 },
});
const butSaisi = {
  id: 87,
  equipeId: 10,
  buteurId: 101,
  assistIds: [102],
  tempsJeuSecondes: 298,
};
const apresBut = { equipe1: 3, equipe2: 1 };
const penaliteSaisie = {
  id: 5,
  equipeId: 10,
  joueurId: 101,
  typePenaliteCode: 'mineure',
  dureeSecondes: 60,
  tempsJeuSecondes: 90,
};
const score = { equipe1: 2, equipe2: 1 };

const CAS: [string, MatchLiveEtat, MatchLiveEtat, object][] = [
  ['MATCH_ANNONCE', PLANIFIE, EN_COURS, direct(null)],
  ['CHRONO_DEMARRE', ANNONCE, EN_COURS, direct(60)],
  // 60 s déjà jouées + 5 min de chrono.
  ['CHRONO_ARRETE', EN_COURS, EN_PAUSE, direct(360)],
  ['MATCH_TERMINE', EN_PAUSE, EN_COURS, direct(60)],
  ['CHRONO_CORRIGE', EN_PAUSE, EN_COURS, direct(42)],
  ['BUT_AJOUTE', EN_COURS, ANNONCE, { score: apresBut, but: butSaisi }],
  ['BUT_MODIFIE', TERMINE, VALIDE, { score: apresBut, but: butSaisi }],
  [
    'BUT_SUPPRIME',
    EN_COURS,
    ANNONCE,
    // État supprimé, et non un but vide.
    {
      score: apresBut,
      but: { ...butSaisi, assistIds: [], tempsJeuSecondes: 120 },
    },
  ],
  ['PENALITE_AJOUTEE', EN_COURS, ANNONCE, { score, penalite: penaliteSaisie }],
  ['PENALITE_MODIFIEE', TERMINE, VALIDE, { score, penalite: penaliteSaisie }],
  [
    'PENALITE_SUPPRIMEE',
    EN_COURS,
    ANNONCE,
    {
      score,
      penalite: {
        ...penaliteSaisie,
        typePenaliteCode: 'MIN2',
        dureeSecondes: 120,
        tempsJeuSecondes: 60,
      },
    },
  ],
];

describe('Journal : un événement par action de la table de marque', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it.each(CAS)(
    '%s : exactement un événement, en dernière écriture',
    async (type, permis, _refuse, attendu) => {
      const m = make(live(permis));
      await m.actions[type]();

      expect(m.journal.enregistrer.mock.calls).toEqual([
        [{ type, numMatch: 1, ...attendu }],
      ]);
      const ordreJournal = m.journal.enregistrer.mock.invocationCallOrder[0];
      const ecritures = [
        m.matchLive.upsert,
        m.matchLive.recomputeScore,
        m.buts.create,
        m.buts.update,
        m.buts.delete,
        m.penalites.create,
        m.penalites.update,
        m.penalites.delete,
      ].flatMap((f) => f.mock.invocationCallOrder);
      expect(ecritures.length).toBeGreaterThan(0);
      expect(Math.max(...ecritures)).toBeLessThan(ordreJournal);
      // Le SSE part après la transaction.
      expect(stream(m)).toBeGreaterThan(ordreJournal);
    },
  );

  it.each(CAS)(
    '%s refusée par l’état du match : aucun événement ni SSE',
    async (type, _permis, refuse) => {
      const m = make(live(refuse));
      await expect(m.actions[type]()).rejects.toThrow();
      expect(m.journal.enregistrer).not.toHaveBeenCalled();
      expect(m.stream.emit).not.toHaveBeenCalled();
    },
  );

  it.each(CAS.filter(([type]) => type !== 'MATCH_ANNONCE'))(
    '%s sur un match inconnu : 404, aucun événement',
    async (type) => {
      const m = make(null);
      await expect(m.actions[type]()).rejects.toMatchObject({ status: 404 });
      expect(m.journal.enregistrer).not.toHaveBeenCalled();
    },
  );

  it.each(CAS)(
    '%s : journal en panne, l’action échoue et rien n’est diffusé (critère 2)',
    async (type, permis) => {
      const m = make(live(permis));
      m.journal.enregistrer.mockRejectedValue(new Error('panne'));
      await expect(m.actions[type]()).rejects.toThrow('panne');
      expect(m.stream.emit).not.toHaveBeenCalled();
    },
  );

  const AVEC_CONTROLE_PREALABLE = [
    'BUT_AJOUTE',
    'BUT_MODIFIE',
    'PENALITE_AJOUTEE',
    'PENALITE_MODIFIEE',
  ];

  it.each(
    AVEC_CONTROLE_PREALABLE.flatMap((type) => [
      [type, EN_PAUSE, EN_COURS],
      [type, EN_COURS, EN_PAUSE],
    ]) as [string, MatchLiveEtat, MatchLiveEtat][],
  )(
    '%s : chrono passé de %s à %s par un autre poste entre-temps → accepté, chrono intact',
    async (type, avant, sousVerrou) => {
      const m = make(live(avant));
      m.matchLive.findByNumMatch
        .mockResolvedValueOnce(live(avant))
        .mockResolvedValueOnce(live(sousVerrou));
      await m.actions[type]();
      expect(m.journal.enregistrer).toHaveBeenCalledTimes(1);
      // La saisie n'écrit jamais l'état ni le chrono.
      expect(m.matchLive.upsert).not.toHaveBeenCalled();
    },
  );

  it.each(AVEC_CONTROLE_PREALABLE)(
    '%s : résultat validé par un autre poste après le contrôle préalable → 409',
    async (type) => {
      const m = make(live(TERMINE));
      m.matchLive.findByNumMatch
        .mockResolvedValueOnce(live(TERMINE))
        .mockResolvedValueOnce(live(VALIDE));
      await expect(m.actions[type]()).rejects.toMatchObject({ status: 409 });
      expect(m.buts.create).not.toHaveBeenCalled();
      expect(m.penalites.create).not.toHaveBeenCalled();
      expect(m.journal.enregistrer).not.toHaveBeenCalled();
    },
  );
});

const stream = (m: { stream: { emit: jest.Mock } }) =>
  m.stream.emit.mock.invocationCallOrder[0];
