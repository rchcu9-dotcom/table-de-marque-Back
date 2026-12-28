import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import { ATELIER_MITRAILLETTE } from '@/domain/challenge/services/mitraillette';
import { parseParisSqlDateTime } from '@/infrastructure/persistence/mysql/date-paris.utils';
import {
  COLONNES_TA,
  penaliteOuDefaut,
  type AtelierSaisie,
  type AtelierSaisieGardien,
  type NatureSaisie,
  type ResultatChamp,
} from '../../domain/atelier-saisie';
import { formatTempsTa } from '../../domain/temps-ta';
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

const SELECT_JOUEUR = {
  id: true,
  equipeId: true,
  numero: true,
  position: true,
  nom: true,
  prenom: true,
  gardienTimeAtelier: true,
  gardienTimeVitesse: true,
  timeVitesse: true,
  timeSlalom: true,
  nbPortes: true,
  tir1: true,
  tir2: true,
  tir3: true,
} as const;

/** Colonnes ta_joueurs (champs Prisma) écrites par atelier de champ. */
export const COLONNES_CHAMP = {
  vitesse: ['timeVitesse', 'tempsVitesse'],
  tir: ['tir1', 'tir2', 'tir3'],
  glisse: ['timeSlalom', 'tempsSlalom', 'nbPortes'],
} as const;

/** Données ta_joueurs à écrire pour un résultat de champ. */
export function donneesResultatChamp(
  r: ResultatChamp,
): Record<string, unknown> {
  switch (r.atelier) {
    case 'vitesse':
      return { timeVitesse: r.tempsMs, tempsVitesse: formatTempsTa(r.tempsMs) };
    case 'tir':
      return { tir1: r.tirs[0], tir2: r.tirs[1], tir3: r.tirs[2] };
    case 'glisse':
      return {
        timeSlalom: r.tempsMs,
        tempsSlalom: formatTempsTa(r.tempsMs),
        nbPortes: r.portes,
      };
  }
}

/** Colonnes Prisma autorisées dans une restauration (instantané avant). */
const COLONNES_RESTAURABLES = new Set<string>([
  ...COLONNES_CHAMP.vitesse,
  ...COLONNES_CHAMP.tir,
  ...COLONNES_CHAMP.glisse,
  'gardienTimeAtelier',
  'gardienTempsAtelier',
  'gardienTimeVitesse',
  'gardienTempsVitesse',
]);

/** GARDIEN_NB_BUT n'est restaurable que par une annulation de la mitraillette. */
function colonneRestaurable(colonne: string, atelier: AtelierSaisie): boolean {
  return colonne === 'gardienNbBut'
    ? atelier === ATELIER_MITRAILLETTE
    : COLONNES_RESTAURABLES.has(colonne);
}

@Injectable()
export class PrismaChallengeSaisieRepository extends ChallengeSaisieRepository {
  private readonly logger = new Logger(PrismaChallengeSaisieRepository.name);
  /** Mémorisé une fois vrai : la table n'est jamais supprimée à chaud. */
  private tablePresente = false;
  private passagesPresents = false;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async tableDisponible(): Promise<boolean> {
    if (this.tablePresente) return true;
    const rows = await this.prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_saisies'
    `;
    this.tablePresente = Number(rows[0]?.n ?? 0) > 0;
    return this.tablePresente;
  }

  async editionActive(): Promise<{ id: number; etape: string } | null> {
    // Même règle que EditionResolverService.getEditionActive().
    return this.prisma.inscEdition.findFirst({
      where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, etape: true },
    });
  }

  async listerEquipes(): Promise<EquipeChallenge[]> {
    const [equipes, gardiens] = await Promise.all([
      this.prisma.$queryRaw<
        { ID: number; EQUIPE: string; CHALLENGE_SQL: string | null }[]
      >`
        SELECT e.ID, e.EQUIPE,
               DATE_FORMAT(MIN(c.CHALLENGE_SAMEDI), '%Y-%m-%d %H:%i:%s') AS CHALLENGE_SQL
        FROM ta_equipes e
        LEFT JOIN ta_classement c ON c.EQUIPE_ID = e.ID
        GROUP BY e.ID, e.EQUIPE
      `,
      this.prisma.taJoueur.findMany({
        select: { equipeId: true, position: true },
      }),
    ]);
    const nbGardiens = new Map<number, number>();
    for (const j of gardiens) {
      if (estGardien({ POSITION: j.position })) {
        nbGardiens.set(j.equipeId, (nbGardiens.get(j.equipeId) ?? 0) + 1);
      }
    }
    return equipes
      .map((e) => ({
        taEquipeId: Number(e.ID),
        nom: e.EQUIPE,
        challengeA:
          parseParisSqlDateTime(e.CHALLENGE_SQL)?.toISOString() ?? null,
        nbGardiens: nbGardiens.get(Number(e.ID)) ?? 0,
      }))
      .sort((a, b) => {
        if (a.challengeA && b.challengeA && a.challengeA !== b.challengeA) {
          return a.challengeA.localeCompare(b.challengeA);
        }
        if (a.challengeA && !b.challengeA) return -1;
        if (!a.challengeA && b.challengeA) return 1;
        return a.nom.localeCompare(b.nom, 'fr');
      });
  }

  async lireEquipe(
    taEquipeId: number,
  ): Promise<{ id: number; nom: string } | null> {
    const e = await this.prisma.taEquipe.findUnique({
      where: { id: taEquipeId },
      select: { id: true, equipe: true },
    });
    return e ? { id: e.id, nom: e.equipe } : null;
  }

  async lireJoueur(taJoueurId: number): Promise<JoueurTa | null> {
    return this.prisma.taJoueur.findUnique({
      where: { id: taJoueurId },
      select: SELECT_JOUEUR,
    });
  }

  async listerJoueursEquipe(taEquipeId: number): Promise<JoueurTa[]> {
    return this.prisma.taJoueur.findMany({
      where: { equipeId: taEquipeId },
      select: SELECT_JOUEUR,
      orderBy: [{ numero: 'asc' }, { nom: 'asc' }],
    });
  }

  async dernieresSaisies(
    editionId: number,
    taJoueurIds: number[],
  ): Promise<DernieresSaisies> {
    const resultat: DernieresSaisies = new Map();
    if (taJoueurIds.length === 0) return resultat;
    const lignes = await this.prisma.challengeSaisie.findMany({
      where: { editionId, taJoueurId: { in: taJoueurIds } },
      select: {
        id: true,
        taJoueurId: true,
        atelier: true,
        nature: true,
        annuleId: true,
      },
      orderBy: { id: 'asc' },
    });
    const annulees = new Set(
      lignes
        .filter((l) => l.nature === 'ANNULATION' && l.annuleId)
        .map((l) => l.annuleId),
    );
    for (const l of lignes) {
      if (l.nature === 'ANNULATION' || annulees.has(l.id)) continue;
      // Ordre croissant : la dernière écriture l'emporte.
      resultat.set(cleSaisie(l.taJoueurId, l.atelier as AtelierSaisie), {
        nature: l.nature as NatureSaisie,
        saisieId: l.id,
      });
    }
    return resultat;
  }

  async enregistrerResultatGardien(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    atelier: AtelierSaisieGardien;
    tempsMs: number;
    details: Record<string, unknown>;
    saisiPar: number;
  }): Promise<{ saisieId: number }> {
    const colonnes = COLONNES_TA[cmd.atelier];
    return this.prisma.$transaction(async (tx) => {
      await tx.taJoueur.update({
        where: { id: cmd.taJoueurId },
        data: {
          [colonnes.time]: cmd.tempsMs,
          [colonnes.temps]: formatTempsTa(cmd.tempsMs),
        },
      });
      const trace = await tx.challengeSaisie.create({
        data: {
          editionId: cmd.editionId,
          taJoueurId: cmd.taJoueurId,
          taEquipeId: cmd.taEquipeId,
          atelier: cmd.atelier,
          nature: 'RESULTAT',
          tempsMs: cmd.tempsMs,
          detailsJson: JSON.stringify(cmd.details),
          saisiPar: cmd.saisiPar,
        },
        select: { id: true },
      });
      return { saisieId: trace.id };
    });
  }

  async enregistrerPresence(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    ateliers: AtelierSaisie[];
    absent: boolean;
    saisiPar: number;
  }): Promise<void> {
    if (cmd.ateliers.length === 0) return;
    await this.prisma.challengeSaisie.createMany({
      data: cmd.ateliers.map((atelier) => ({
        editionId: cmd.editionId,
        taJoueurId: cmd.taJoueurId,
        taEquipeId: cmd.taEquipeId,
        atelier,
        nature: cmd.absent ? 'ABSENT' : 'PRESENT',
        saisiPar: cmd.saisiPar,
      })),
    });
  }

  // ===== Feature 1 =====

  async passagesDisponibles(): Promise<boolean> {
    if (this.passagesPresents) return true;
    const rows = await this.prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'challenge_passages'
    `;
    this.passagesPresents = Number(rows[0]?.n ?? 0) > 0;
    return this.passagesPresents;
  }

  async enregistrerResultatChamp(cmd: {
    editionId: number;
    taJoueurId: number;
    taEquipeId: number;
    resultat: ResultatChamp;
    saisiPar: number;
  }): Promise<{ saisieId: number }> {
    const colonnes = COLONNES_CHAMP[cmd.resultat.atelier] as readonly string[];
    const select = Object.fromEntries(colonnes.map((c) => [c, true]));
    return this.prisma.$transaction(async (tx) => {
      const avant = (await tx.taJoueur.findUnique({
        where: { id: cmd.taJoueurId },
        select,
      })) as Record<string, unknown> | null;
      await tx.taJoueur.update({
        where: { id: cmd.taJoueurId },
        data: donneesResultatChamp(cmd.resultat),
      });
      const r = cmd.resultat;
      const details: Record<string, unknown> = { avant: avant ?? {} };
      if (r.atelier === 'tir') details.tirs = r.tirs;
      else details.source = r.source;
      if (r.atelier === 'glisse') details.portes = r.portes;
      const trace = await tx.challengeSaisie.create({
        data: {
          editionId: cmd.editionId,
          taJoueurId: cmd.taJoueurId,
          taEquipeId: cmd.taEquipeId,
          atelier: r.atelier,
          nature: 'RESULTAT',
          tempsMs: r.atelier === 'tir' ? null : r.tempsMs,
          detailsJson: JSON.stringify(details),
          saisiPar: cmd.saisiPar,
        },
        select: { id: true },
      });
      return { saisieId: trace.id };
    });
  }

  async lireSaisie(saisieId: number): Promise<SaisieTrace | null> {
    const l = await this.prisma.challengeSaisie.findUnique({
      where: { id: saisieId },
    });
    if (!l) return null;
    let details: Record<string, unknown> | null = null;
    try {
      details = l.detailsJson
        ? (JSON.parse(l.detailsJson) as Record<string, unknown>)
        : null;
    } catch {
      details = null;
    }
    return {
      id: l.id,
      editionId: l.editionId,
      taJoueurId: l.taJoueurId,
      taEquipeId: l.taEquipeId,
      atelier: l.atelier as AtelierSaisie,
      nature: l.nature as NatureSaisie,
      saisiLe: l.saisiLe,
      tempsMs: l.tempsMs ?? null,
      details,
    };
  }

  async estAnnulee(saisieId: number): Promise<boolean> {
    const n = await this.prisma.challengeSaisie.count({
      where: { nature: 'ANNULATION', annuleId: saisieId },
    });
    return n > 0;
  }

  /** Dernier RESULTAT non annulé d'un couple avant une saisie donnée (repli sans instantané). */
  async resultatPrecedent(saisie: SaisieTrace): Promise<SaisieTrace | null> {
    const lignes = await this.prisma.challengeSaisie.findMany({
      where: {
        editionId: saisie.editionId,
        taJoueurId: saisie.taJoueurId,
        atelier: saisie.atelier,
        id: { lt: saisie.id },
      },
      select: { id: true, nature: true, annuleId: true },
      orderBy: { id: 'asc' },
    });
    const annulees = new Set(
      lignes.filter((l) => l.nature === 'ANNULATION').map((l) => l.annuleId),
    );
    const precedent = lignes
      .filter((l) => l.nature === 'RESULTAT' && !annulees.has(l.id))
      .at(-1);
    return precedent ? this.lireSaisie(precedent.id) : null;
  }

  async annulerSaisie(cmd: {
    saisie: SaisieTrace;
    restaurer: Record<string, unknown> | null;
    saisiPar: number;
  }): Promise<void> {
    const data = Object.fromEntries(
      Object.entries(cmd.restaurer ?? {}).filter(([c]) =>
        colonneRestaurable(c, cmd.saisie.atelier),
      ),
    );
    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) {
        await tx.taJoueur.update({
          where: { id: cmd.saisie.taJoueurId },
          data,
        });
      }
      await tx.challengeSaisie.create({
        data: {
          editionId: cmd.saisie.editionId,
          taJoueurId: cmd.saisie.taJoueurId,
          taEquipeId: cmd.saisie.taEquipeId,
          atelier: cmd.saisie.atelier,
          nature: 'ANNULATION',
          annuleId: cmd.saisie.id,
          saisiPar: cmd.saisiPar,
        },
      });
    });
  }

  async lirePassages(
    editionId: number,
  ): Promise<Map<number, EtatPassageEquipe>> {
    const lignes = await this.prisma.challengePassage.findMany({
      where: { editionId },
      select: { taEquipeId: true, appeleeAt: true, termineeAt: true },
    });
    return new Map(
      lignes.map((l) => [
        l.taEquipeId,
        { appeleeA: l.appeleeAt, termineeA: l.termineeAt },
      ]),
    );
  }

  async appelerEquipe(
    editionId: number,
    taEquipeId: number,
    par: number,
  ): Promise<boolean> {
    const existant = await this.prisma.challengePassage.findUnique({
      where: { editionId_taEquipeId: { editionId, taEquipeId } },
      select: { appeleeAt: true },
    });
    if (existant?.appeleeAt) return false; // la première date d'appel est conservée
    await this.prisma.challengePassage.upsert({
      where: { editionId_taEquipeId: { editionId, taEquipeId } },
      create: { editionId, taEquipeId, appeleeAt: new Date(), updatedBy: par },
      update: { appeleeAt: new Date(), updatedBy: par },
    });
    return true;
  }

  async terminerPassage(
    editionId: number,
    taEquipeId: number,
    par: number,
  ): Promise<void> {
    const maintenant = new Date();
    await this.prisma.challengePassage.upsert({
      where: { editionId_taEquipeId: { editionId, taEquipeId } },
      create: { editionId, taEquipeId, termineeAt: maintenant, updatedBy: par },
      update: { termineeAt: maintenant, updatedBy: par },
    });
  }

  /**
   * Colonnes hors modèle Prisma (voir schema.prisma) : SQL brut. Colonnes
   * absentes (migration non appliquée) → défauts, jamais d'erreur en lecture.
   */
  async lireParametres(editionId: number): Promise<ParametresChallenge> {
    try {
      const rows = await this.prisma.$queryRaw<
        { porte: number | bigint | null; but: number | bigint | null }[]
      >`
        SELECT challenge_penalite_porte_s AS porte, challenge_penalite_but_s AS but
        FROM insc_editions WHERE id = ${editionId}
      `;
      return {
        penalitePorteS: penaliteOuDefaut(rows[0]?.porte),
        penaliteButS: penaliteOuDefaut(rows[0]?.but),
      };
    } catch (err) {
      this.logger.warn(
        `Pénalités du challenge illisibles (migration absente ?) : ${String(err)}`,
      );
      return {
        penalitePorteS: penaliteOuDefaut(null),
        penaliteButS: penaliteOuDefaut(null),
      };
    }
  }

  async ecrireParametres(
    editionId: number,
    p: Partial<ParametresChallenge>,
  ): Promise<ParametresChallenge> {
    if (p.penalitePorteS !== undefined) {
      await this.prisma.$executeRaw`
        UPDATE insc_editions SET challenge_penalite_porte_s = ${p.penalitePorteS} WHERE id = ${editionId}
      `;
    }
    if (p.penaliteButS !== undefined) {
      await this.prisma.$executeRaw`
        UPDATE insc_editions SET challenge_penalite_but_s = ${p.penaliteButS} WHERE id = ${editionId}
      `;
    }
    return this.lireParametres(editionId);
  }

  async parametresDisponibles(): Promise<boolean> {
    const rows = await this.prisma.$queryRaw<{ n: bigint | number }[]>`
      SELECT COUNT(*) AS n FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'insc_editions'
        AND COLUMN_NAME IN ('challenge_penalite_porte_s', 'challenge_penalite_but_s')
    `;
    return Number(rows[0]?.n ?? 0) === 2;
  }

  async editionExiste(editionId: number): Promise<boolean> {
    const n = await this.prisma.inscEdition.count({ where: { id: editionId } });
    return n > 0;
  }
}
