import { Injectable, Logger } from '@nestjs/common';
import {
  ChallengeFinalesVitesseReader,
  type EtatFinalesVitesse,
} from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import {
  DISCIPLINE_VITESSE_JOUEURS,
  type CreneauChallengeJour,
  type DisciplineFinale,
} from '@/domain/challenge/services/finales-vitesse';
import { PrismaService } from './prisma.service';
import {
  SELECT_JOUEUR_FINALES,
  candidatsDepuisJoueurs,
  resultatsDepuisLignes,
  tirageDepuisLignes,
} from './challenge-finales.mapping';

@Injectable()
export class MySqlChallengeFinalesVitesseReader extends ChallengeFinalesVitesseReader {
  private readonly logger = new Logger(MySqlChallengeFinalesVitesseReader.name);
  /** Un seul avertissement par type de lecture : le polling relit en boucle. */
  private readonly signales = new Set<string>();

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async lireEtat(
    discipline: DisciplineFinale = DISCIPLINE_VITESSE_JOUEURS,
  ): Promise<EtatFinalesVitesse | null> {
    try {
      const editionId = await this.editionActive();
      if (editionId === null) return null;
      const where = { editionId, discipline };
      const [lignesTirage, lignesArrivees, joueurs, equipes] =
        await Promise.all([
          this.prisma.challengeFinaleTirage.findMany({ where }),
          this.prisma.challengeFinaleArrivee.findMany({ where }),
          this.prisma.taJoueur.findMany({ select: SELECT_JOUEUR_FINALES }),
          this.prisma.taEquipe.findMany({ select: { id: true, equipe: true } }),
        ]);
      const candidats = candidatsDepuisJoueurs(joueurs, discipline);
      if (lignesTirage.length === 0 && candidats.length === 0) return null;
      return {
        editionId,
        candidats,
        equipes: new Map(equipes.map((e) => [e.id, e.equipe])),
        tirage: tirageDepuisLignes(lignesTirage, joueurs),
        resultats: resultatsDepuisLignes(lignesArrivees),
      };
    } catch (err) {
      this.signaler('finales', err);
      return null;
    }
  }

  async lireCreneauxChallenge(): Promise<CreneauChallengeJour[]> {
    try {
      const editionId = await this.editionActive();
      if (editionId === null) return [];
      // Créneaux sans équipe compris : ils portent l'horaire d'une phase.
      const lignes = await this.prisma.creneauActivite.findMany({
        where: { editionId },
        select: { heureDebut: true, activite: { select: { label: true } } },
      });
      return lignes.map((l) => ({
        debut: l.heureDebut,
        activiteLabel: l.activite.label,
      }));
    } catch (err) {
      this.signaler('horaires', err);
      return [];
    }
  }

  /** Même règle que EditionResolverService.getEditionActive(). */
  private async editionActive(): Promise<number | null> {
    const edition = await this.prisma.inscEdition.findFirst({
      where: { etape: { not: 'CREATION_NOUVEAU_TOURNOI' } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return edition?.id ?? null;
  }

  private signaler(lecture: string, err: unknown): void {
    if (this.signales.has(lecture)) return;
    this.signales.add(lecture);
    this.logger.warn(
      `Lecture des ${lecture} vitesse impossible (migration challenge_finales absente ?) : ${String(err)}`,
    );
  }
}
