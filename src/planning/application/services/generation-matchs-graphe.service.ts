import { Injectable } from '@nestjs/common';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import {
  MatchGenere,
  PhaseCompetition,
} from '../../domain/entities/match-genere.entity';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { FormatPhase } from '../../domain/entities/format/format-phase.entity';
import { mecaniqueGroupe } from '../../domain/entities/format/format-groupe.entity';
import { NumeroMatchAllocator } from './numero-match-allocator';
import { GenerationMatchsOutput, Qualifie } from './generation-matchs.service';
import { parseGroupePlaceholder } from './placeholder-ref.parser';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import {
  MotifSurfacage,
  ordonnancerJour,
  ReglesOrdonnancement,
  RencontreAOrdonnancer,
} from '../../domain/services/ordonnancement-patinoire';
import {
  nombreTours,
  toursCercle,
} from '../../domain/services/tours-championnat';
import {
  dureeJourneeEstimeeMin,
  IntervalleTours,
  repartirTours,
} from '../../domain/services/repartition-tours';
import { FormatGroupe } from '../../domain/entities/format/format-groupe.entity';
import {
  libellePerdant,
  libelleRang,
  libelleVainqueur,
} from '../../domain/regles/libelles-placeholder';

export type GenerationMatchsGrapheInput = {
  graphe: FormatGraphe;
  equipes: EquipeSimulation[];
  joursParPhase: Map<number, InscEditionJour[]>;
  dureeMatchPouleMin: number;
  dureeMatchFinalMin: number;
  dureeSurfacageMin: number;
  dureeInterMatchMin: number;
  nbPatinoires: number;
  allocator: NumeroMatchAllocator;
  /**
   * Place ALIAS de Phase 1 → ref d'équipe (tirage des poules, cf.
   * EquipesSimulationService). Absent : équipes versées dans l'ordre.
   */
  affectationParPlace?: Map<number, string>;
  /**
   * Ordonnancement sur la patinoire (spec planning-ordonnancement-patinoire-
   * et-surfacage, O7 et O8). Absents ou null : surfaçage après chaque match,
   * pas de surfaçage forcé avant la finale, délai de clôture nul.
   */
  surfacageTousLesNMatchs?: number | null;
  surfacageAvantFinale?: boolean;
  delaiClotureClassementMin?: number | null;
};

type PairingBrut = {
  refA: string;
  nomA: string;
  refB: string;
  nomB: string;
  refVainqueurProduit?: string;
  refPerdantProduit?: string;
};

/** Métadonnées d'une rencontre en attente d'ordonnancement (O2 a), indexées par `cle`. */
type RencontreMeta = {
  pairing: PairingBrut;
  phase: PhaseCompetition;
  poule: string | null;
  groupeId: number;
  dureeMin: number;
};

/** Rencontres d'un jour 5v5, à ordonnancer ensemble (O2 b). */
type JourAOrdonnancer = {
  jour: InscEditionJour;
  rencontres: RencontreAOrdonnancer[];
};

const POULE_CODES = 'ABCDEFGHIJKLMNOP'.split('');

/** Groupe source d'un participant : `placeholder:groupe-{id}-rang-{n}`, sinon null. */
function groupeSource(ref: string): number | null {
  return parseGroupePlaceholder(ref)?.groupeId ?? null;
}

@Injectable()
export class GenerationMatchsGrapheService {
  genere(input: GenerationMatchsGrapheInput): GenerationMatchsOutput {
    const {
      graphe,
      equipes,
      joursParPhase,
      dureeMatchPouleMin,
      dureeMatchFinalMin,
      dureeSurfacageMin,
      dureeInterMatchMin,
      nbPatinoires,
      allocator,
      affectationParPlace,
    } = input;

    // Matchs des jours 3V3 : placés immédiatement par l'ancien algorithme (spec §5).
    const matches3v3: MatchGenere[] = [];
    const poules = new Map<string, string[]>();
    const qualifies: Qualifie[] = [];

    // Rencontres des jours 5v5, ordonnancées après le parcours du graphe (O2).
    const joursAOrdonnancer = new Map<number, JourAOrdonnancer>();
    const metaParCle = new Map<string, RencontreMeta>();
    let compteurCle = 0;

    // Trie les phases par ordre
    const phasesTriees = [...graphe.phases].sort((a, b) => a.ordre - b.ordre);
    const dernierePhase = phasesTriees[phasesTriees.length - 1];
    // Finale (O4) : dernier groupe (ordre maximal) de la dernière phase.
    const groupeFinaleId = dernierePhase
      ? ([...graphe.groupes]
          .filter((g) => g.phaseId === dernierePhase.id)
          .sort((a, b) => b.ordre - a.ordre)[0]?.id ?? null)
      : null;

    const ajouterRencontres = (
      pairings: PairingBrut[],
      tours: number[],
      jour: InscEditionJour,
      phaseOrdre: number,
      groupe: { id: number; ordre: number },
      estPoule: boolean,
      phaseLabel: PhaseCompetition,
      pouleParRef: Map<string, string>,
      dureeMin: number,
    ) => {
      if (!joursAOrdonnancer.has(jour.numeroJour)) {
        joursAOrdonnancer.set(jour.numeroJour, { jour, rencontres: [] });
      }
      const cible = joursAOrdonnancer.get(jour.numeroJour)!;
      pairings.forEach((pairing, i) => {
        const cle = `j${jour.numeroJour}-g${groupe.id}-${compteurCle++}`;
        metaParCle.set(cle, {
          pairing,
          phase: phaseLabel,
          poule: pouleParRef.get(pairing.refA) ?? null,
          groupeId: groupe.id,
          dureeMin,
        });
        cible.rencontres.push({
          cle,
          phaseOrdre,
          groupeId: groupe.id,
          groupeOrdre: groupe.ordre,
          estPoule,
          tour: tours[i] ?? 0,
          participants: [
            { ref: pairing.refA, groupeSourceId: groupeSource(pairing.refA) },
            { ref: pairing.refB, groupeSourceId: groupeSource(pairing.refB) },
          ],
          dureeMin,
          estFinale: groupe.id === groupeFinaleId,
        });
      });
    };

    // Affectation d'un allocateur de code de poule global (pas juste pour la Phase 1)
    let pouleCodeIdx = 0;

    // Map groupeId → code de poule alloué (uniquement si CHAMPIONNAT)
    const pouleParGroupe = new Map<number, string>();

    // Map groupeId → refs résolues (équipes affectées au groupe)
    const refsParGroupe = new Map<
      number,
      Array<{ ref: string; nom: string }>
    >();

    // Phase 1 : affecte les équipes aux places ALIAS positionellement
    const phase1 = phasesTriees[0];
    if (phase1) {
      const groupesPhase1 = graphe.groupes
        .filter((g) => g.phaseId === phase1.id)
        .sort((a, b) => a.ordre - b.ordre);

      const equipeParRefP1 = new Map(equipes.map((e) => [e.ref, e]));
      let equipeIdx = 0;
      for (const groupe of groupesPhase1) {
        const refsGroupe: Array<{ ref: string; nom: string }> = [];
        const placesTriees = [...groupe.places].sort(
          (a, b) => a.position - b.position,
        );
        for (const place of placesTriees) {
          // Affectation explicite (tirage des poules) si fournie ; sinon,
          // comportement historique : équipes versées dans l'ordre de la liste.
          const equipe = affectationParPlace
            ? equipeParRefP1.get(affectationParPlace.get(place.id) ?? '')
            : equipes[equipeIdx++];
          if (equipe) {
            refsGroupe.push({ ref: equipe.ref, nom: equipe.nom });
          }
        }
        refsParGroupe.set(groupe.id, refsGroupe);
      }
    }

    // Parcours des phases dans l'ordre
    for (const phase of phasesTriees) {
      // Jours de la phase dans l'ordre (spec planning-phase-sur-plusieurs-jours, P3).
      const joursPhase = [...(joursParPhase.get(phase.id) ?? [])].sort(
        (a, b) => a.numeroJour - b.numeroJour || a.id - b.id,
      );
      const groupesPhase = graphe.groupes
        .filter((g) => g.phaseId === phase.id)
        .sort((a, b) => a.ordre - b.ordre);
      // Un seul découpage des tours par phase, partagé par toutes ses poules (P2) :
      // le tour t de chaque poule se joue le jour qui couvre l'index global t.
      const intervalleDuJour = this.repartitionDePhase(
        phase.jours,
        joursPhase,
        groupesPhase,
        this.estimateurJournee(input, phase.id, groupeFinaleId),
      );
      // Match unique rattaché à plusieurs jours : joué une seule fois, le dernier jour (P7).
      const dernierJour =
        joursPhase.length > 0 ? [joursPhase[joursPhase.length - 1]] : [];

      for (const groupe of groupesPhase) {
        const refsGroupe = refsParGroupe.get(groupe.id) ?? [];
        if (refsGroupe.length < 2) continue;

        const mecanique = mecaniqueGroupe(groupe);

        if (mecanique === 'RONDE_SUISSE') {
          throw new Error(
            `La formule "Ronde suisse" n'est pas encore prise en charge par la génération ` +
              `automatique du planning (groupe "${groupe.nom}", id=${groupe.id}). ` +
              `Configurez ce groupe en "Championnat" en attendant.`,
          );
        }

        if (mecanique === 'CHAMPIONNAT') {
          // Alloue un code de poule
          const pouleCode = POULE_CODES[pouleCodeIdx % POULE_CODES.length];
          pouleCodeIdx++;
          pouleParGroupe.set(groupe.id, pouleCode);
          poules.set(
            pouleCode,
            refsGroupe.map((r) => r.ref),
          );

          const equipeParRef = new Map(equipes.map((e) => [e.ref, e]));
          // Méthode du cercle (P1) : chaque rencontre n'est générée qu'une fois.
          const tours = this.toursDuGroupe(refsGroupe, equipeParRef);
          const pouleParRef = new Map<string, string>();
          for (const { ref } of refsGroupe) pouleParRef.set(ref, pouleCode);

          const phase1Label: PhaseCompetition =
            phase.ordre === 1
              ? 'BRASSAGE'
              : phase.ordre === phasesTriees.length
                ? 'FINALE'
                : 'QUALIFICATION';

          for (const jour of joursPhase) {
            // Seuls les tours de ce jour (P8) ; index global de tour conservé.
            const { debut, fin } = intervalleDuJour(jour.id);
            const indexTours: number[] = [];
            const pairings: PairingBrut[] = [];
            for (let t = debut; t < Math.min(fin, tours.length); t++) {
              for (const p of tours[t]) {
                pairings.push(p);
                indexTours.push(t);
              }
            }
            if (pairings.length === 0) continue;
            if (jour.typeJournee === '3V3') {
              matches3v3.push(
                ...this.placerMatchsSurJour(
                  pairings,
                  jour,
                  phase1Label,
                  pouleParRef,
                  dureeMatchPouleMin,
                  dureeSurfacageMin,
                  dureeInterMatchMin,
                  nbPatinoires,
                  allocator,
                  groupe.id,
                ),
              );
              continue;
            }
            ajouterRencontres(
              pairings,
              indexTours,
              jour,
              phase.ordre,
              groupe,
              true,
              phase1Label,
              pouleParRef,
              dureeMatchPouleMin,
            );
          }

          // Génère les qualifiés pour les rangs LIE vers le groupe cible
          const liensGroupe = graphe.liens
            .filter((l) => l.groupeSourceId === groupe.id && l.etat === 'LIE')
            .sort((a, b) => a.rangSource - b.rangSource);

          for (const lien of liensGroupe) {
            qualifies.push({
              ref: `placeholder:groupe-${groupe.id}-rang-${lien.rangSource}`,
              nom: libelleRang(lien.rangSource, groupe.nom),
              poule: pouleCode,
              rang: lien.rangSource,
            });
          }

          // Propage vers groupes cibles
          for (const lien of liensGroupe) {
            if (lien.groupeCibleId != null) {
              const refsExistants = refsParGroupe.get(lien.groupeCibleId) ?? [];
              refsExistants.push({
                ref: `placeholder:groupe-${groupe.id}-rang-${lien.rangSource}`,
                nom: libelleRang(lien.rangSource, groupe.nom),
              });
              refsParGroupe.set(lien.groupeCibleId, refsExistants);
            }
          }
        } else {
          // MATCH_UNIQUE : une seule paire
          if (refsGroupe.length < 2) continue;
          const a = refsGroupe[0];
          const b = refsGroupe[1];

          const refVainqueur = `placeholder:groupe-${groupe.id}-rang-1`;
          const refPerdant = `placeholder:groupe-${groupe.id}-rang-2`;

          const pairing: PairingBrut = {
            refA: a.ref,
            nomA: a.nom,
            refB: b.ref,
            nomB: b.nom,
            refVainqueurProduit: refVainqueur,
            refPerdantProduit: refPerdant,
          };

          const phaseLabel: PhaseCompetition =
            phase.ordre === phasesTriees.length ? 'FINALE' : 'QUALIFICATION';

          for (const jour of dernierJour) {
            if (jour.typeJournee === '3V3') {
              matches3v3.push(
                ...this.placerMatchsSurJour(
                  [pairing],
                  jour,
                  phaseLabel,
                  new Map(),
                  dureeMatchFinalMin,
                  dureeSurfacageMin,
                  dureeInterMatchMin,
                  nbPatinoires,
                  allocator,
                  groupe.id,
                ),
              );
              continue;
            }
            ajouterRencontres(
              [pairing],
              [0],
              jour,
              phase.ordre,
              groupe,
              false,
              phaseLabel,
              new Map(),
              dureeMatchFinalMin,
            );
          }

          // Propage vainqueur et perdant vers groupes cibles
          const liensGroupe = graphe.liens
            .filter((l) => l.groupeSourceId === groupe.id)
            .sort((a, b) => a.rangSource - b.rangSource);

          for (const lien of liensGroupe) {
            if (lien.etat !== 'LIE' || lien.groupeCibleId == null) continue;
            const ref = lien.rangSource === 1 ? refVainqueur : refPerdant;
            const nom =
              lien.rangSource === 1
                ? libelleVainqueur(groupe.nom)
                : libellePerdant(groupe.nom);
            const refsExistants = refsParGroupe.get(lien.groupeCibleId) ?? [];
            refsExistants.push({ ref, nom });
            refsParGroupe.set(lien.groupeCibleId, refsExistants);
          }
        }
      }
    }

    const regles: ReglesOrdonnancement = {
      nbPatinoires: Math.max(1, nbPatinoires || 1),
      dureeSurfacageMin,
      surfacageTousLesNMatchs: input.surfacageTousLesNMatchs ?? 1,
      surfacageAvantFinale: input.surfacageAvantFinale ?? false,
      delaiClotureClassementMin: input.delaiClotureClassementMin ?? 0,
      dureeInterMatchMin: dureeInterMatchMin || 0,
    };
    const { matches: matches5v5, surfacages } = this.ordonnancerEtNumeroter(
      [...joursAOrdonnancer.values()].sort(
        (a, b) => a.jour.numeroJour - b.jour.numeroJour,
      ),
      metaParCle,
      regles,
      dureeSurfacageMin,
      allocator,
    );

    const matches = [...matches5v5, ...matches3v3].sort(
      (a, b) =>
        a.jour - b.jour ||
        a.dateHeure.getTime() - b.dateHeure.getTime() ||
        a.numMatch - b.numMatch,
    );
    return { matches, poules, qualifies, surfacages };
  }

  /**
   * O2 b et c : ordonnancement de chaque jour 5v5, puis numérotation
   * chronologique de toutes les lignes (matchs et surfaçages mêlés dans la
   * séquence 5v5, convention 2026). `matchCase` = rang chronologique du match
   * dans sa journée.
   */
  private ordonnancerEtNumeroter(
    jours: JourAOrdonnancer[],
    metaParCle: Map<string, RencontreMeta>,
    regles: ReglesOrdonnancement,
    dureeSurfacageMin: number,
    allocator: NumeroMatchAllocator,
  ): { matches: MatchGenere[]; surfacages: SurfacageGenere[] } {
    type Ligne =
      | {
          type: 'match';
          jour: number;
          debut: Date;
          patinoire: number;
          cle: string;
        }
      | {
          type: 'surfacage';
          jour: number;
          debut: Date;
          patinoire: number;
          motif: MotifSurfacage;
        };

    const lignes: Ligne[] = [];
    for (const { jour, rencontres } of jours) {
      if (rencontres.length === 0) continue;
      const ordo = ordonnancerJour(rencontres, jour.heureDebut, regles);
      for (const m of ordo.matchs) {
        lignes.push({
          type: 'match',
          jour: jour.numeroJour,
          debut: m.debut,
          patinoire: m.patinoire,
          cle: m.cle,
        });
      }
      for (const s of ordo.surfacages) {
        lignes.push({
          type: 'surfacage',
          jour: jour.numeroJour,
          debut: s.debut,
          patinoire: s.patinoire,
          motif: s.motif,
        });
      }
    }
    lignes.sort(
      (a, b) =>
        a.jour - b.jour ||
        a.debut.getTime() - b.debut.getTime() ||
        a.patinoire - b.patinoire ||
        (a.type === b.type ? 0 : a.type === 'match' ? -1 : 1),
    );

    const matches: MatchGenere[] = [];
    const surfacages: SurfacageGenere[] = [];
    const matchCaseParJour = new Map<number, number>();
    for (const ligne of lignes) {
      const numMatch = allocator.suivant(false);
      if (ligne.type === 'surfacage') {
        surfacages.push(
          new SurfacageGenere(
            numMatch,
            ligne.jour,
            ligne.patinoire,
            ligne.debut,
            dureeSurfacageMin,
            ligne.motif,
          ),
        );
        continue;
      }
      const meta = metaParCle.get(ligne.cle)!;
      const matchCase = (matchCaseParJour.get(ligne.jour) ?? 0) + 1;
      matchCaseParJour.set(ligne.jour, matchCase);
      matches.push(
        new MatchGenere(
          numMatch,
          ligne.jour,
          matchCase,
          meta.pairing.refA,
          meta.pairing.nomA,
          meta.pairing.refB,
          meta.pairing.nomB,
          ligne.debut,
          meta.dureeMin,
          false,
          meta.poule,
          meta.phase,
          meta.pairing.refVainqueurProduit ?? null,
          meta.groupeId,
          meta.pairing.refPerdantProduit ?? null,
          ligne.patinoire,
        ),
      );
    }
    return { matches, surfacages };
  }

  /**
   * Calcule les participants attendus par jour de phase (pour le placement
   * des repas — même contrat que GenerationMatchsService).
   */
  participantsAttendusParJour(
    matches: MatchGenere[],
    qualifies: Qualifie[],
    joursFinale: InscEditionJour[],
  ): Map<number, { ref: string; nom: string }[]> {
    const parJour = new Map<number, { ref: string; nom: string }[]>();
    if (joursFinale.length === 0) return parJour;

    const refsCouverts = new Set<string>();

    for (const jour of joursFinale) {
      const parRef = new Map<string, string>();
      for (const m of matches) {
        if (m.jour !== jour.numeroJour) continue;
        parRef.set(m.equipe1Ref, m.equipe1Nom);
        parRef.set(m.equipe2Ref, m.equipe2Nom);
        refsCouverts.add(m.equipe1Ref);
        refsCouverts.add(m.equipe2Ref);
      }
      parJour.set(
        jour.numeroJour,
        [...parRef.entries()].map(([ref, nom]) => ({ ref, nom })),
      );
    }

    const nonCouverts = qualifies.filter((q) => !refsCouverts.has(q.ref));
    if (nonCouverts.length > 0) {
      const dernierJour = joursFinale[joursFinale.length - 1];
      const participants = parJour.get(dernierJour.numeroJour) ?? [];
      participants.push(
        ...nonCouverts.map((q) => ({ ref: q.ref, nom: q.nom })),
      );
      parJour.set(dernierJour.numeroJour, participants);
    }

    return parJour;
  }

  /**
   * Tours du groupe par la méthode du cercle (P1), dans l'ordre des places.
   * Noms : celui de l'équipe résolue, sinon le libellé du placeholder.
   */
  private toursDuGroupe(
    refs: Array<{ ref: string; nom: string }>,
    equipeParRef: Map<string, EquipeSimulation>,
  ): PairingBrut[][] {
    const nomParRef = new Map(refs.map((r) => [r.ref, r.nom]));
    const nomDe = (ref: string) =>
      equipeParRef.get(ref)?.nom || nomParRef.get(ref) || ref;
    return toursCercle(refs.map((r) => r.ref)).map((tour) =>
      tour.map(({ refA, refB }) => ({
        refA,
        nomA: nomDe(refA),
        refB,
        nomB: nomDe(refB),
      })),
    );
  }

  /**
   * Répartition des tours de la phase entre ses jours (P2 à P4 bis) : nombre
   * de tours = maximum des tours de ses poules (plus de 2 places), saisie par
   * jour si au moins un jour en a une, sinon remplissage de chaque jour selon
   * sa durée estimée (autant de tours que l'amplitude du jour le permet).
   */
  private repartitionDePhase(
    associations: FormatPhase['jours'],
    joursPhase: InscEditionJour[],
    groupesPhase: FormatGroupe[],
    estimateur: (
      jourId: number,
      poules: FormatGroupe[],
      debut: number,
      nb: number,
    ) => number,
  ): (jourId: number) => IntervalleTours {
    const poules = groupesPhase.filter(
      (g) => mecaniqueGroupe(g) !== 'MATCH_UNIQUE' && g.places.length > 2,
    );
    const totalTours = Math.max(
      0,
      ...poules.map((g) => nombreTours(g.places.length)),
    );
    const nbToursParJour = new Map(
      associations.map((a) => [a.editionJourId, a.nbTours]),
    );
    const { parJour } = repartirTours(
      totalTours,
      joursPhase.map((j) => ({
        jourId: j.id,
        numeroJour: j.numeroJour,
        nbTours: nbToursParJour.get(j.id) ?? null,
        capaciteMin: (j.heureFin.getTime() - j.heureDebut.getTime()) / 60_000,
        dureeEstimeeMin: (debut: number, nb: number) =>
          estimateur(j.id, poules, debut, nb),
      })),
    );
    return (jourId) => parJour.get(jourId) ?? { debut: 0, fin: 0 };
  }

  /**
   * Durée estimée d'une journée pour la répartition automatique (P4 bis) :
   * matchs des tours candidats de la phase, plus les matchs que les autres
   * phases jouent ce jour-là (match unique : le dernier jour de sa phase, P7 ;
   * poule d'une autre phase : ses matchs répartis également sur ses jours).
   */
  private estimateurJournee(
    input: GenerationMatchsGrapheInput,
    phaseId: number,
    groupeFinaleId: number | null,
  ): (
    jourId: number,
    poules: FormatGroupe[],
    debut: number,
    nb: number,
  ) => number {
    const { graphe, joursParPhase } = input;
    const autresParJour = new Map<number, number[]>();
    const ajouter = (jourId: number, duree: number) =>
      autresParJour.set(jourId, [...(autresParJour.get(jourId) ?? []), duree]);
    let jourFinaleId: number | null = null;
    for (const autre of graphe.phases) {
      const jours = [...(joursParPhase.get(autre.id) ?? [])].sort(
        (a, b) => a.numeroJour - b.numeroJour || a.id - b.id,
      );
      if (jours.length === 0) continue;
      const dernier = jours[jours.length - 1];
      for (const g of graphe.groupes.filter((x) => x.phaseId === autre.id)) {
        if (g.id === groupeFinaleId) jourFinaleId = dernier.id;
        if (autre.id === phaseId) continue;
        const mecanique = mecaniqueGroupe(g);
        if (mecanique === 'MATCH_UNIQUE') {
          ajouter(dernier.id, input.dureeMatchFinalMin);
        } else if (g.places.length > 2) {
          const nbMatchs = (g.places.length * (g.places.length - 1)) / 2;
          for (let i = 0; i < nbMatchs; i++)
            ajouter(jours[i % jours.length].id, input.dureeMatchPouleMin);
        }
      }
    }

    return (jourId, poules, debut, nb) => {
      const durees: number[] = [];
      for (let t = debut; t < debut + nb; t++) {
        for (const g of poules) {
          if (t < nombreTours(g.places.length))
            for (let k = 0; k < Math.floor(g.places.length / 2); k++)
              durees.push(input.dureeMatchPouleMin);
        }
      }
      const autres = autresParJour.get(jourId) ?? [];
      return dureeJourneeEstimeeMin({
        dureesMatchsMin: [...durees, ...autres],
        nbPatinoires: input.nbPatinoires,
        dureeSurfacageMin: input.dureeSurfacageMin,
        surfacageTousLesNMatchs: input.surfacageTousLesNMatchs ?? 1,
        dureeInterMatchMin: input.dureeInterMatchMin,
        // Le délai de clôture ne s'ajoute que si des matchs dépendants
        // suivent la poule ce jour-là.
        delaiClotureMin:
          durees.length > 0 && autres.length > 0
            ? (input.delaiClotureClassementMin ?? 0)
            : 0,
        surfacageAvantFinale:
          (input.surfacageAvantFinale ?? false) && jourFinaleId === jourId,
      });
    };
  }

  /**
   * Ancien placement par vagues, conservé pour les jours 3V3 uniquement
   * (spec planning-ordonnancement-patinoire-et-surfacage §5).
   */
  private placerMatchsSurJour(
    pairings: PairingBrut[],
    jour: InscEditionJour,
    phase: PhaseCompetition,
    pouleParRef: Map<string, string>,
    dureeMatchMin: number,
    dureeSurfacageMin: number,
    dureeInterMatchMin: number,
    nbPatinoires: number,
    allocator: NumeroMatchAllocator,
    groupeId: number,
  ): MatchGenere[] {
    const patinoires = Math.max(1, nbPatinoires || 1);
    const pas = dureeMatchMin + dureeSurfacageMin + (dureeInterMatchMin || 0);
    const is3v3 = jour.typeJournee === '3V3';

    const restants = [...pairings];
    const matchesResult: MatchGenere[] = [];
    let vague = 0;
    let matchCase = 1;

    while (restants.length > 0) {
      const equipesUtilisees = new Set<string>();
      const debutVague = new Date(
        jour.heureDebut.getTime() + vague * pas * 60_000,
      );
      let creneauxLibres = patinoires;
      for (let i = 0; i < restants.length && creneauxLibres > 0; ) {
        const pairing = restants[i];
        if (
          equipesUtilisees.has(pairing.refA) ||
          equipesUtilisees.has(pairing.refB)
        ) {
          i++;
          continue;
        }
        equipesUtilisees.add(pairing.refA);
        equipesUtilisees.add(pairing.refB);
        restants.splice(i, 1);
        creneauxLibres--;

        const poule = pouleParRef.get(pairing.refA) ?? null;
        matchesResult.push(
          new MatchGenere(
            allocator.suivant(is3v3),
            jour.numeroJour,
            matchCase++,
            pairing.refA,
            pairing.nomA,
            pairing.refB,
            pairing.nomB,
            debutVague,
            dureeMatchMin,
            is3v3,
            poule,
            phase,
            pairing.refVainqueurProduit ?? null,
            groupeId,
            pairing.refPerdantProduit ?? null,
          ),
        );
      }
      vague++;
      if (vague > pairings.length + patinoires + 5) break;
    }

    return matchesResult;
  }
}
