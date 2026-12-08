import { Injectable } from '@nestjs/common';
import { MatchGenere } from '../../domain/entities/match-genere.entity';
import { ActiviteGeneree } from '../../domain/entities/simulation-result.entity';
import { InscEditionJour } from '../../domain/entities/inscription-edition-jour.entity';
import { EquipeSimulation } from '../../domain/entities/equipe-simulation.entity';
import { MatriceDelaiMinActivite } from '../../domain/entities/parametres-sportifs.entity';
import { SurfacageGenere } from '../../domain/entities/surfacage-genere.entity';
import {
  ElementPlanning,
  ViolationPlanning,
} from '../../domain/entities/violation-planning.entity';
import { parseGroupePlaceholder } from './placeholder-ref.parser';
import {
  ElementEquipe,
  ResolveurNoms,
  ViolationBrute,
  construireViolation,
  hhmm,
  idViolation,
  jourDePaire,
  libelleActivite,
  libelleElement,
  messageChevauchement,
  messageConflitPossible,
  messageDelai,
  trierViolations,
  versElementPlanning,
} from './violations-libelles';
import {
  conflitsPossibles,
  groupesAtteignablesDepuisMatchs,
} from './conflits-possibles';

/**
 * Violations collectées avant tri, dédoublonnées par id (spec
 * planning-violations-3, S6) : une même violation détectée deux fois reste
 * unique ; deux équipes homonymes restent deux violations.
 */
type Collecte = Map<string, ViolationBrute>;

function ajouter(
  violations: Collecte,
  violation: ViolationPlanning,
  debutMs: number | null,
  rang: 0 | 1 = 1,
): void {
  if (violations.has(violation.id)) return;
  violations.set(violation.id, { violation, rang, debutMs });
}

export type VerificationInput = {
  matches: MatchGenere[];
  activites: ActiviteGeneree[];
  jours: InscEditionJour[];
  delaiMinActivite: MatriceDelaiMinActivite | null;
  nbPatinoires: number;
  equipes: EquipeSimulation[];
  /**
   * Spec planning-ordonnancement-patinoire-et-surfacage (O12), tous facultatifs :
   * surfaçages de la simulation (chevauchements par patinoire), délai de
   * clôture des classements et groupes « poule » (plus de 2 places) auxquels
   * il s'applique (contrôle des dépendances).
   */
  surfacages?: SurfacageGenere[];
  delaiClotureClassementMin?: number | null;
  groupesPoule?: Set<number>;
  /**
   * Spec planning-violations-2 (M7), facultatif : nom des groupes du format
   * (id → nom), pour nommer le groupe source dans les dépendances.
   */
  nomsGroupes?: Map<number, string>;
  /**
   * Spec planning-repas-j2-conflits-phases-finales (R1), facultatif : groupes qu'une
   * équipe d'un groupe peut rejoindre selon son classement (fermeture transitive du
   * format). Absent : déduit des refs `placeholder:groupe-…` des matchs (simulation).
   */
  groupesAtteignables?: Map<number, Set<number>>;
};

/**
 * Paramètres de la vérification indépendants du contenu du planning
 * (spec planning-violations-1, A1). Conservés avec la simulation pour que
 * l'ajustement revérifie avec exactement les règles de la simulation.
 */
export type ContexteVerification = Pick<
  VerificationInput,
  | 'jours'
  | 'delaiMinActivite'
  | 'nbPatinoires'
  | 'delaiClotureClassementMin'
  | 'groupesPoule'
  | 'nomsGroupes'
>;

const MIN = 60_000;

function elementMatch(m: MatchGenere): ElementPlanning {
  return {
    kind: 'match',
    numMatch: m.numMatch,
    debut: m.dateHeure,
    fin: new Date(m.dateHeure.getTime() + m.dureeMin * MIN),
    patinoire: m.patinoire,
  };
}

@Injectable()
export class VerificationPlanningService {
  /** Texte des violations, dans l'ordre de `verifierDetail` (S2). */
  verifier(input: VerificationInput): string[] {
    return this.verifierDetail(input).map((v) => v.message);
  }

  /**
   * Violations structurées, triées (spec planning-violations-3, S2) : seule
   * source ; le texte de `verifier` en est dérivé.
   */
  verifierDetail(input: VerificationInput): ViolationPlanning[] {
    const violations: Collecte = new Map();
    const noms = new ResolveurNoms(input);

    this.verifierHorsHoraires(input, violations);
    this.verifierParEquipe(input, noms, violations);
    this.verifierPatinoires(input, violations);
    this.verifierDependances(input, noms, violations);
    this.verifierConflitsPossibles(input, noms, violations);

    // Équipes fictives (bloquant par défaut pour la confirmation, cf. §7).
    const nbFictives = input.equipes.filter((e) => e.fictive).length;
    if (nbFictives > 0) {
      ajouter(
        violations,
        {
          ...construireViolation({
            type: 'EQUIPES_FICTIVES',
            jour: null,
            equipe: null,
            elements: [],
            constateMin: nbFictives,
            message: `${nbFictives} équipe(s) fictive(s) présente(s) dans le planning — confirmation bloquée sauf contournement explicite`,
          }),
          id: 'EQUIPES_FICTIVES',
        },
        null,
        0,
      );
    }

    return trierViolations([...violations.values()]);
  }

  /**
   * Chevauchements et délais minimaux entre deux éléments consécutifs du
   * planning d'une équipe (matchs et activités). Règles inchangées ; messages
   * rédigés avec noms, libellés et horaires (spec planning-violations-2, M4).
   */
  private verifierParEquipe(
    input: VerificationInput,
    noms: ResolveurNoms,
    violations: Collecte,
  ): void {
    const matrice = input.delaiMinActivite ?? {};
    const parEquipe = this.regrouperParEquipe(input.matches, input.activites);

    for (const [ref, elementsEquipe] of parEquipe) {
      const triees = [...elementsEquipe].sort(
        (a, b) => a.debut.getTime() - b.debut.getTime(),
      );
      const nom = noms.equipe(ref);

      for (let i = 1; i < triees.length; i++) {
        const prec = triees[i - 1];
        const act = triees[i];
        const jour = jourDePaire(prec, act, input.jours);
        const commun = {
          jour,
          equipe: { ref, nom },
          elements: [versElementPlanning(prec), versElementPlanning(act)],
        };

        if (act.debut < prec.fin) {
          const overlap = Math.round(
            (prec.fin.getTime() - act.debut.getTime()) / MIN,
          );
          ajouter(
            violations,
            construireViolation({
              ...commun,
              type: 'CHEVAUCHEMENT',
              constateMin: overlap,
              manqueMin: overlap,
              message: messageChevauchement({
                equipe: nom,
                jour,
                precedent: libelleElement(prec, noms, 'plage'),
                suivant: libelleElement(act, noms, 'plage'),
                dureeMin: overlap,
              }),
            }),
            prec.debut.getTime(),
          );
          continue;
        }

        const gapMin = Math.round(
          (act.debut.getTime() - prec.fin.getTime()) / MIN,
        );
        const minGap = matrice[prec.cleMatrice]?.[act.cleMatrice] ?? 0;
        if (gapMin < minGap) {
          ajouter(
            violations,
            construireViolation({
              ...commun,
              type: 'DELAI',
              exigeMin: minGap,
              constateMin: gapMin,
              manqueMin: minGap - gapMin,
              message: messageDelai({
                equipe: nom,
                jour,
                precedent: libelleElement(prec, noms, 'plage'),
                suivant: libelleElement(act, noms, 'debut'),
                ecartMin: gapMin,
                exigeMin: minGap,
              }),
            }),
            prec.debut.getTime(),
          );
        }
      }
    }
  }

  /** Planning de chaque équipe, éléments enrichis pour la rédaction (M1). */
  private regrouperParEquipe(
    matches: MatchGenere[],
    activites: ActiviteGeneree[],
  ): Map<string, ElementEquipe[]> {
    const map = new Map<string, ElementEquipe[]>();
    const push = (ref: string, element: ElementEquipe) => {
      if (!map.has(ref)) map.set(ref, []);
      map.get(ref)!.push(element);
    };

    for (const m of matches) {
      const fin = new Date(m.dateHeure.getTime() + m.dureeMin * MIN);
      const commun = {
        kind: 'match' as const,
        cleMatrice: 'match' as const,
        debut: m.dateHeure,
        fin,
        numMatch: m.numMatch,
        jour: m.jour,
        patinoire: m.patinoire,
      };
      push(m.equipe1Ref, {
        ...commun,
        ref: m.equipe1Ref,
        adversaireRef: m.equipe2Ref,
      });
      push(m.equipe2Ref, {
        ...commun,
        ref: m.equipe2Ref,
        adversaireRef: m.equipe1Ref,
      });
    }
    for (const a of activites) {
      push(a.equipeRef, {
        kind: 'activite',
        ref: a.equipeRef,
        cleMatrice: String(a.activiteId),
        debut: a.debut,
        fin: a.fin,
        activiteId: a.activiteId,
        label: a.activiteLabel,
        creneauId: a.creneauId,
      });
    }
    return map;
  }

  /**
   * §2.9 : un match hors de la plage horaire de son jour est signalé, une fois
   * par match (et non plus une fois par équipe). Il n'est jamais tronqué.
   */
  private verifierHorsHoraires(
    input: VerificationInput,
    violations: Collecte,
  ): void {
    const jourParNumero = new Map(input.jours.map((j) => [j.numeroJour, j]));
    for (const m of input.matches) {
      const jour = jourParNumero.get(m.jour);
      if (!jour) continue;
      const element = elementMatch(m);
      const commun = {
        type: 'HORS_HORAIRES' as const,
        jour: m.jour,
        equipe: null,
        elements: [element],
      };
      if (m.dateHeure < jour.heureDebut) {
        ajouter(
          violations,
          construireViolation({
            ...commun,
            suffixeId: 'debut',
            manqueMin: Math.round(
              (jour.heureDebut.getTime() - m.dateHeure.getTime()) / MIN,
            ),
            message: `Match n°${m.numMatch} (jour ${m.jour}) hors horaires : début ${hhmm(m.dateHeure)} avant le début de la journée (${hhmm(jour.heureDebut)})`,
          }),
          m.dateHeure.getTime(),
        );
      }
      if (element.fin > jour.heureFin) {
        ajouter(
          violations,
          construireViolation({
            ...commun,
            suffixeId: 'fin',
            manqueMin: Math.round(
              (element.fin.getTime() - jour.heureFin.getTime()) / MIN,
            ),
            message: `Match n°${m.numMatch} (jour ${m.jour}) hors horaires : fin ${hhmm(element.fin)} après la fin de la journée (${hhmm(jour.heureFin)})`,
          }),
          m.dateHeure.getTime(),
        );
      }
    }
  }

  /**
   * Occupation des patinoires. Patinoire connue (moteur d'ordonnancement) :
   * intervalles [début, fin[ des matchs et surfaçages d'une même patinoire et
   * d'un même jour. Sinon (ancien moteur, TA_MATCHS relu) : règle historique
   * des départs identiques au-delà du nombre de patinoires.
   */
  private verifierPatinoires(
    input: VerificationInput,
    violations: Collecte,
  ): void {
    type Occupation = {
      libelle: string;
      debut: number;
      fin: number;
      element: ElementPlanning;
    };
    const parPatinoire = new Map<string, Occupation[]>();
    const occuper = (jour: number, patinoire: number, o: Occupation) => {
      const cle = `${jour}|${patinoire}`;
      if (!parPatinoire.has(cle)) parPatinoire.set(cle, []);
      parPatinoire.get(cle)!.push(o);
    };
    const sansPatinoire: MatchGenere[] = [];
    for (const m of input.matches) {
      if (m.patinoire == null) {
        sansPatinoire.push(m);
        continue;
      }
      occuper(m.jour, m.patinoire, {
        libelle: `match n°${m.numMatch}`,
        debut: m.dateHeure.getTime(),
        fin: m.dateHeure.getTime() + m.dureeMin * MIN,
        element: elementMatch(m),
      });
    }
    for (const s of input.surfacages ?? []) {
      const fin = s.debut.getTime() + s.dureeMin * MIN;
      occuper(s.jour, s.patinoire, {
        libelle: `surfaçage de ${hhmm(s.debut)}`,
        debut: s.debut.getTime(),
        fin,
        element: {
          kind: 'surfacage',
          jour: s.jour,
          patinoire: s.patinoire,
          debut: s.debut,
          fin: new Date(fin),
        },
      });
    }
    for (const [cle, occupations] of parPatinoire) {
      const [jour, patinoire] = cle.split('|');
      const triees = [...occupations].sort(
        (a, b) => a.debut - b.debut || a.fin - b.fin,
      );
      for (let i = 1; i < triees.length; i++) {
        const prec = triees[i - 1];
        const act = triees[i];
        if (act.debut < prec.fin) {
          const overlap = Math.round((prec.fin - act.debut) / MIN);
          ajouter(
            violations,
            construireViolation({
              type: 'PATINOIRE',
              jour: Number(jour),
              equipe: null,
              elements: [prec.element, act.element],
              constateMin: overlap,
              manqueMin: overlap,
              message: `Jour ${jour}, patinoire ${patinoire} : ${act.libelle} chevauche ${prec.libelle} (${overlap} min)`,
            }),
            act.debut,
          );
        }
      }
    }

    const parJourEtCreneau = new Map<string, MatchGenere[]>();
    for (const m of sansPatinoire) {
      const cle = `${m.jour}|${m.dateHeure.getTime()}`;
      if (!parJourEtCreneau.has(cle)) parJourEtCreneau.set(cle, []);
      parJourEtCreneau.get(cle)!.push(m);
    }
    const disponibles = input.nbPatinoires || 1;
    for (const [cle, simultanes] of parJourEtCreneau) {
      const count = simultanes.length;
      if (count > Math.max(1, disponibles)) {
        const [jour, debutMs] = cle.split('|');
        ajouter(
          violations,
          construireViolation({
            type: 'PATINOIRE',
            jour: Number(jour),
            equipe: null,
            elements: [...simultanes]
              .sort((a, b) => a.numMatch - b.numMatch)
              .map(elementMatch),
            exigeMin: disponibles,
            constateMin: count,
            manqueMin: count - disponibles,
            message: `Jour ${jour} : ${count} matchs simultanés pour ${disponibles} patinoire(s) disponible(s)`,
          }),
          Number(debutMs),
        );
      }
    }
  }

  /**
   * §2.7 : un match alimenté par le rang d'un groupe ne commence pas avant la
   * fin du dernier match de ce groupe le même jour, plus le délai de clôture si
   * ce groupe est une poule. Repère surtout les ajustements manuels.
   */
  private verifierDependances(
    input: VerificationInput,
    noms: ResolveurNoms,
    violations: Collecte,
  ): void {
    const delaiMin = Math.max(0, input.delaiClotureClassementMin ?? 0);
    const groupesPoule = input.groupesPoule ?? new Set<number>();
    /** Dernier match (fin la plus tardive) de chaque groupe, par jour. */
    const dernierParJourEtGroupe = new Map<
      string,
      { fin: number; match: MatchGenere }
    >();
    for (const m of input.matches) {
      if (m.groupeId == null) continue;
      const cle = `${m.jour}|${m.groupeId}`;
      const fin = m.dateHeure.getTime() + m.dureeMin * MIN;
      const actuel = dernierParJourEtGroupe.get(cle);
      if (!actuel || fin > actuel.fin)
        dernierParJourEtGroupe.set(cle, { fin, match: m });
    }
    for (const m of input.matches) {
      for (const ref of [m.equipe1Ref, m.equipe2Ref]) {
        const source = parseGroupePlaceholder(ref);
        if (!source || source.groupeId === m.groupeId) continue;
        const dernier = dernierParJourEtGroupe.get(
          `${m.jour}|${source.groupeId}`,
        );
        if (dernier == null) continue;
        const delaiApplique = groupesPoule.has(source.groupeId) ? delaiMin : 0;
        const cloture = dernier.fin + delaiApplique * MIN;
        const debut = m.dateHeure.getTime();
        if (debut < cloture) {
          ajouter(
            violations,
            construireViolation({
              type: 'DEPENDANCE',
              jour: m.jour,
              equipe: null,
              elements: [elementMatch(dernier.match), elementMatch(m)].sort(
                (a, b) => a.debut.getTime() - b.debut.getTime(),
              ),
              exigeMin: delaiApplique,
              constateMin: Math.round((debut - dernier.fin) / MIN),
              manqueMin: Math.round((cloture - debut) / MIN),
              message: `Match n°${m.numMatch} (jour ${m.jour}) : commence à ${hhmm(m.dateHeure)}, avant la clôture du groupe source ${noms.groupe(source.groupeId)} (${hhmm(new Date(cloture))})`,
            }),
            debut,
          );
        }
      }
    }
  }

  /**
   * Spec planning-repas-j2-conflits-phases-finales (R1) : créneau d'une équipe connue
   * qu'un match encore à placeholder peut chevaucher selon son classement. Avertissement
   * non bloquant, une violation par créneau, sans suggestion de correction.
   */
  private verifierConflitsPossibles(
    input: VerificationInput,
    noms: ResolveurNoms,
    violations: Collecte,
  ): void {
    const atteignables =
      input.groupesAtteignables ??
      groupesAtteignablesDepuisMatchs(input.matches);
    for (const c of conflitsPossibles(
      input.matches,
      input.activites,
      atteignables,
    )) {
      const a = c.activite;
      const elementActivite: ElementPlanning = {
        kind: 'activite',
        activiteId: a.activiteId,
        label: a.activiteLabel,
        creneauId: a.creneauId,
        equipeRef: a.equipeRef,
        debut: a.debut,
        fin: a.fin,
      };
      const equipe = { ref: a.equipeRef, nom: noms.equipe(a.equipeRef) };
      const jour = c.matchs[0]?.jour ?? null;
      ajouter(
        violations,
        {
          ...construireViolation({
            type: 'CONFLIT_POSSIBLE',
            jour,
            equipe,
            elements: [elementActivite, ...c.matchs.map(elementMatch)],
            constateMin: c.recouvrementMaxMin,
            message: messageConflitPossible({
              equipe: equipe.nom,
              jour,
              activite: `${libelleActivite(a.activiteLabel, a.activiteId)} (${hhmm(a.debut)}–${hhmm(a.fin)})`,
              matchs: c.matchs.map((m) => ({
                numMatch: m.numMatch,
                debut: m.dateHeure,
              })),
            }),
          }),
          // Stable par créneau (S5), même si la liste des matchs touchés évolue.
          id: idViolation('CONFLIT_POSSIBLE', a.equipeRef, [elementActivite]),
        },
        a.debut.getTime(),
      );
    }
  }
}
