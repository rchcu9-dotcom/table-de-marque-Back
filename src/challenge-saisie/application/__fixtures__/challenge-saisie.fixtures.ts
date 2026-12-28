/* eslint-disable @typescript-eslint/require-await -- dépôt en mémoire : contrat async sans I/O */
import {
  ChallengeSaisieRepository,
  cleSaisie,
  type DernieresSaisies,
  type EquipeChallenge,
  type EtatPassageEquipe,
  type JoueurTa,
  type ParametresChallenge,
  type SaisieTrace,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  ChallengeFinalesRepository,
  CourseDejaEnregistreeError,
} from '../../domain/repositories/challenge-finales.repository';
import { ChallengeMitrailletteRepository } from '../../domain/repositories/challenge-mitraillette.repository';
import {
  ATELIER_MITRAILLETTE,
  etatDepuisTraces,
} from '@/domain/challenge/services/mitraillette';
import type {
  CandidatJ1,
  Qualifie,
  ResultatCourse,
} from '@/domain/challenge/services/finales-vitesse';
import type {
  AtelierSaisie,
  AtelierSaisieGardien,
  NatureSaisie,
  ResultatChamp,
} from '../../domain/atelier-saisie';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import type { NotifierChallengeService } from '../services/notifier-challenge.service';

export type LigneTrace = {
  id: number;
  editionId: number;
  taJoueurId: number;
  taEquipeId: number;
  atelier: AtelierSaisie;
  nature: NatureSaisie;
  tempsMs: number | null;
  details: Record<string, unknown> | null;
  annuleId: number | null;
  saisiPar: number;
  saisiLe?: Date;
};

export const joueur = (p: Partial<JoueurTa> & { id: number }): JoueurTa => ({
  equipeId: 10,
  numero: p.id,
  position: 'G',
  nom: `Nom${p.id}`,
  prenom: `Prenom${p.id}`,
  gardienTimeAtelier: 0,
  gardienTimeVitesse: 0,
  timeVitesse: 0,
  timeSlalom: 0,
  nbPortes: 0,
  tir1: null,
  tir2: null,
  tir3: null,
  ...p,
});

/**
 * Dépôt en mémoire, fidèle au contrat du dépôt Prisma : ta_joueurs (résultat
 * retenu) et trace en ajout seul, dernière ligne non annulée = état courant.
 */
export class ChallengeSaisieRepositoryMemoire extends ChallengeSaisieRepository {
  table = true;
  edition: { id: number; etape: string } | null = {
    id: 3,
    etape: 'TOURNOI_DEMARRE',
  };
  equipes: { id: number; nom: string; challengeA: string | null }[] = [
    { id: 10, nom: 'Rennes', challengeA: '2027-05-22T08:00:00.000Z' },
  ];
  joueurs = new Map<number, JoueurTa>();
  trace: LigneTrace[] = [];
  /** Temps retenus écrits dans les colonnes TEMPS texte (format TA). */
  tempsTexte = new Map<string, number>();
  /** Horloge des traces (saisiLe), réglable par les tests d'annulation. */
  maintenant = () => new Date();
  passagesOk = true;
  parametresOk = true;
  passages = new Map<number, EtatPassageEquipe>();
  parametres = new Map<number, ParametresChallenge>();
  editions = new Set<number>([3]);
  appels: { editionId: number; taEquipeId: number; par: number }[] = [];

  constructor(joueurs: JoueurTa[] = []) {
    super();
    for (const j of joueurs) this.joueurs.set(j.id, { ...j });
  }

  async tableDisponible() {
    return this.table;
  }
  async editionActive() {
    return this.edition;
  }
  async listerEquipes(): Promise<EquipeChallenge[]> {
    return this.equipes.map((e) => ({
      taEquipeId: e.id,
      nom: e.nom,
      challengeA: e.challengeA,
      nbGardiens: [...this.joueurs.values()].filter(
        (j) => j.equipeId === e.id && j.position === 'G',
      ).length,
    }));
  }
  async lireEquipe(id: number) {
    const e = this.equipes.find((x) => x.id === id);
    return e ? { id: e.id, nom: e.nom } : null;
  }
  async lireJoueur(id: number) {
    const j = this.joueurs.get(id);
    return j ? { ...j } : null;
  }
  async listerJoueursEquipe(equipeId: number) {
    return [...this.joueurs.values()].filter((j) => j.equipeId === equipeId);
  }
  async dernieresSaisies(
    editionId: number,
    ids: number[],
  ): Promise<DernieresSaisies> {
    const res: DernieresSaisies = new Map();
    const annulees = new Set(
      this.trace.filter((l) => l.annuleId).map((l) => l.annuleId),
    );
    for (const l of this.trace) {
      if (l.editionId !== editionId || !ids.includes(l.taJoueurId)) continue;
      if (l.nature === 'ANNULATION' || annulees.has(l.id)) continue;
      res.set(cleSaisie(l.taJoueurId, l.atelier), {
        nature: l.nature,
        saisieId: l.id,
      });
    }
    return res;
  }
  async enregistrerResultatGardien(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    atelier: AtelierSaisieGardien;
    tempsMs: number;
    details: Record<string, unknown>;
    saisiPar: number;
  }) {
    const j = this.joueurs.get(cmd.taJoueurId)!;
    if (cmd.atelier === 'gardien_gammes') j.gardienTimeAtelier = cmd.tempsMs;
    else j.gardienTimeVitesse = cmd.tempsMs;
    const id = this.trace.length + 1;
    this.trace.push({
      id,
      editionId: cmd.editionId,
      taJoueurId: cmd.taJoueurId,
      taEquipeId: cmd.taEquipeId,
      atelier: cmd.atelier,
      nature: 'RESULTAT',
      tempsMs: cmd.tempsMs,
      details: cmd.details,
      annuleId: null,
      saisiPar: cmd.saisiPar,
      saisiLe: this.maintenant(),
    });
    return { saisieId: id };
  }
  async enregistrerPresence(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    ateliers: AtelierSaisie[];
    absent: boolean;
    saisiPar: number;
  }) {
    for (const atelier of cmd.ateliers) {
      this.trace.push({
        id: this.trace.length + 1,
        editionId: cmd.editionId,
        taJoueurId: cmd.taJoueurId,
        taEquipeId: cmd.taEquipeId,
        atelier,
        nature: cmd.absent ? 'ABSENT' : 'PRESENT',
        tempsMs: null,
        details: null,
        annuleId: null,
        saisiPar: cmd.saisiPar,
        saisiLe: this.maintenant(),
      });
    }
  }

  // ===== Feature 1 : joueurs de champ, passages, annulation, paramètres =====
  async passagesDisponibles() {
    return this.passagesOk;
  }
  async parametresDisponibles() {
    return this.parametresOk;
  }
  private versTrace(l: LigneTrace): SaisieTrace {
    return {
      id: l.id,
      editionId: l.editionId,
      taJoueurId: l.taJoueurId,
      taEquipeId: l.taEquipeId,
      atelier: l.atelier,
      nature: l.nature,
      saisiLe: l.saisiLe ?? new Date(0),
      tempsMs: l.tempsMs,
      details: l.details,
    };
  }
  async resultatPrecedent(saisie: SaisieTrace) {
    const annulees = new Set(this.trace.map((l) => l.annuleId));
    const l = this.trace
      .filter(
        (x) =>
          x.editionId === saisie.editionId &&
          x.taJoueurId === saisie.taJoueurId &&
          x.atelier === saisie.atelier &&
          x.id < saisie.id &&
          x.nature === 'RESULTAT' &&
          !annulees.has(x.id),
      )
      .at(-1);
    return l ? this.versTrace(l) : null;
  }
  async enregistrerResultatChamp(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    resultat: ResultatChamp;
    saisiPar: number;
  }) {
    const j = this.joueurs.get(cmd.taJoueurId)!;
    const r = cmd.resultat;
    let avant: Record<string, unknown>;
    const details: Record<string, unknown> = {};
    if (r.atelier === 'vitesse') {
      avant = { timeVitesse: j.timeVitesse };
      j.timeVitesse = r.tempsMs;
      details.source = r.source;
    } else if (r.atelier === 'tir') {
      avant = { tir1: j.tir1, tir2: j.tir2, tir3: j.tir3 };
      [j.tir1, j.tir2, j.tir3] = r.tirs;
      details.tirs = r.tirs;
    } else {
      avant = { timeSlalom: j.timeSlalom, nbPortes: j.nbPortes };
      j.timeSlalom = r.tempsMs;
      j.nbPortes = r.portes;
      details.source = r.source;
      details.portes = r.portes;
    }
    const id = this.trace.length + 1;
    this.trace.push({
      id,
      editionId: cmd.editionId,
      taJoueurId: cmd.taJoueurId,
      taEquipeId: cmd.taEquipeId,
      atelier: r.atelier,
      nature: 'RESULTAT',
      tempsMs: r.atelier === 'tir' ? null : r.tempsMs,
      details: { ...details, avant },
      annuleId: null,
      saisiPar: cmd.saisiPar,
      saisiLe: this.maintenant(),
    });
    return { saisieId: id };
  }
  async lireSaisie(id: number) {
    const l = this.trace.find((x) => x.id === id);
    return l ? this.versTrace(l) : null;
  }
  async estAnnulee(id: number) {
    return this.trace.some(
      (l) => l.nature === 'ANNULATION' && l.annuleId === id,
    );
  }
  /** Colonnes restaurées, par appel (vérification des tests). */
  restaurations: (Record<string, unknown> | null)[] = [];
  async annulerSaisie(cmd: {
    saisie: SaisieTrace;
    restaurer: Record<string, unknown> | null;
    saisiPar: number;
  }) {
    this.restaurations.push(cmd.restaurer);
    const j = this.joueurs.get(cmd.saisie.taJoueurId);
    if (j && cmd.restaurer) {
      const cible = j as unknown as Record<string, unknown>;
      for (const [c, v] of Object.entries(cmd.restaurer)) {
        if (c in cible) cible[c] = v;
      }
    }
    this.trace.push({
      id: this.trace.length + 1,
      editionId: cmd.saisie.editionId,
      taJoueurId: cmd.saisie.taJoueurId,
      taEquipeId: cmd.saisie.taEquipeId,
      atelier: cmd.saisie.atelier,
      nature: 'ANNULATION',
      tempsMs: null,
      details: null,
      annuleId: cmd.saisie.id,
      saisiPar: cmd.saisiPar,
      saisiLe: this.maintenant(),
    });
  }
  async lirePassages() {
    return new Map(this.passages);
  }
  async appelerEquipe(editionId: number, taEquipeId: number, par: number) {
    this.appels.push({ editionId, taEquipeId, par });
    const p = this.passages.get(taEquipeId) ?? {
      appeleeA: null,
      termineeA: null,
    };
    this.passages.set(taEquipeId, {
      ...p,
      appeleeA: p.appeleeA ?? this.maintenant(),
    });
    return !p.appeleeA;
  }
  async terminerPassage(_editionId: number, taEquipeId: number) {
    const p = this.passages.get(taEquipeId) ?? {
      appeleeA: null,
      termineeA: null,
    };
    this.passages.set(taEquipeId, { ...p, termineeA: this.maintenant() });
  }
  async lireParametres(editionId: number) {
    return (
      this.parametres.get(editionId) ?? { penalitePorteS: 5, penaliteButS: 5 }
    );
  }
  async ecrireParametres(editionId: number, p: Partial<ParametresChallenge>) {
    const nouveau = { ...(await this.lireParametres(editionId)), ...p };
    this.parametres.set(editionId, nouveau);
    return nouveau;
  }
  async editionExiste(editionId: number) {
    return this.editions.has(editionId);
  }
}

export function notifierFactice() {
  const notifier = { notifier: jest.fn() };
  return notifier as unknown as NotifierChallengeService & {
    notifier: jest.Mock;
  };
}

export function contexte(repo: ChallengeSaisieRepository) {
  return new ChallengeSaisieContexteService(repo);
}

/** Dépôt mémoire des finales vitesse J2 (feature 3), fidèle au dépôt Prisma. */
export class ChallengeFinalesRepositoryMemoire extends ChallengeFinalesRepository {
  tables = true;
  tirage: Qualifie[] = [];
  figeLe: Date | null = null;
  resultats: ResultatCourse[] = [];
  validations: Parameters<ChallengeFinalesRepository['validerCourse']>[0][] =
    [];
  reouvertures: Parameters<ChallengeFinalesRepository['rouvrirCourses']>[0][] =
    [];

  constructor(
    public candidats: CandidatJ1[] = [],
    public equipes: { taEquipeId: number; nom: string }[] = [],
  ) {
    super();
  }

  async finalesDisponibles() {
    return this.tables;
  }
  async lireCandidatsJ1() {
    return this.candidats;
  }
  async lireEquipes() {
    return this.equipes;
  }
  async lireTirage() {
    return { qualifies: this.tirage, figeLe: this.figeLe };
  }
  async lireResultats() {
    return this.resultats;
  }
  async validerCourse(
    cmd: Parameters<ChallengeFinalesRepository['validerCourse']>[0],
  ) {
    const { tour, numero } = cmd;
    if (this.resultats.some((r) => r.tour === tour && r.numero === numero)) {
      throw new CourseDejaEnregistreeError();
    }
    this.validations.push(cmd);
    if (cmd.tirageAFiger) {
      this.tirage = cmd.tirageAFiger;
      this.figeLe = new Date();
    }
    this.resultats = [
      ...this.resultats,
      {
        tour,
        numero,
        arrivees: cmd.arrivees.map((a) => ({
          taJoueurId: a.taJoueurId,
          place: a.place,
          abandon: a.abandon,
        })),
        valideeLe: new Date(),
      },
    ];
  }
  async rouvrirCourses(
    cmd: Parameters<ChallengeFinalesRepository['rouvrirCourses']>[0],
  ) {
    this.reouvertures.push(cmd);
    this.resultats = this.resultats.filter(
      (r) =>
        !cmd.courses.some((c) => c.tour === r.tour && c.numero === r.numero),
    );
    if (this.resultats.length === 0) {
      this.tirage = [];
      this.figeLe = null;
    }
  }
}

/**
 * Dépôt mémoire de la mitraillette J2 (feature 4) : partage les joueurs et la
 * trace du dépôt de saisie, pour que présence et annulation y soient visibles.
 */
export class ChallengeMitrailletteRepositoryMemoire extends ChallengeMitrailletteRepository {
  /** Copie de ta_joueurs.GARDIEN_NB_BUT. */
  nbButs = new Map<number, number | null>();

  constructor(private readonly saisies: ChallengeSaisieRepositoryMemoire) {
    super();
  }

  async listerGardiens(editionId: number) {
    const etats = etatDepuisTraces(
      this.saisies.trace
        .filter(
          (l) =>
            l.editionId === editionId && l.atelier === ATELIER_MITRAILLETTE,
        )
        .map((l) => ({
          id: l.id,
          taJoueurId: l.taJoueurId,
          nature: l.nature,
          annuleId: l.annuleId,
          detailsJson: l.details ? JSON.stringify(l.details) : null,
        })),
    );
    return [...this.saisies.joueurs.values()]
      .filter((j) => j.position === 'G')
      .map((j) => ({
        taJoueurId: j.id,
        taEquipeId: j.equipeId,
        numero: j.numero,
        prenom: j.prenom,
        nom: j.nom,
        equipeNom:
          this.saisies.equipes.find((e) => e.id === j.equipeId)?.nom ??
          `Équipe ${j.equipeId}`,
        tempsGammesMs: j.gardienTimeAtelier > 0 ? j.gardienTimeAtelier : null,
        etat: etats.get(j.id) ?? { statut: 'A_PASSER' as const },
      }));
  }

  async enregistrerButs(
    cmd: Parameters<ChallengeMitrailletteRepository['enregistrerButs']>[0],
  ) {
    const id = this.saisies.trace.length + 1;
    this.saisies.trace.push({
      id,
      editionId: cmd.editionId,
      taJoueurId: cmd.taJoueurId,
      taEquipeId: cmd.taEquipeId,
      atelier: ATELIER_MITRAILLETTE,
      nature: 'RESULTAT',
      tempsMs: null,
      details: {
        buts: cmd.buts,
        avant: { gardienNbBut: this.nbButs.get(cmd.taJoueurId) ?? null },
      },
      annuleId: null,
      saisiPar: cmd.saisiPar,
      saisiLe: this.saisies.maintenant(),
    });
    this.nbButs.set(cmd.taJoueurId, cmd.buts);
    return { saisieId: id };
  }
}
