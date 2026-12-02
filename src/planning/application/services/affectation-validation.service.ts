import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanningPrismaService } from '../../infrastructure/persistence/planning-prisma.service';
import { FormatGraphe } from '../../domain/entities/format/format-graphe.entity';
import { AffectationPlace } from '../../domain/entities/affectation-place.entity';
import { placesAffectablesPhase1 } from '../../domain/regles/equipes-retenues';

export type AffectationBrute = {
  placeId: number;
  equipeRefId?: number | null;
  equipeLibelle?: string | null;
};

/** Comparaison insensible à la casse, aux accents et aux espaces de bord. */
export function cleLibelle(libelle: string): string {
  return libelle.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/**
 * Invariants d'affectation (architecture A2) :
 * - XOR equipeRefId / equipeLibelle (les deux absents = place libre) ;
 * - seules les places ALIAS de la Phase 1 de l'édition ;
 * - une équipe du référentiel au plus une fois par édition ;
 * - un libellé libre non vide, ≤ 100 caractères, unique par édition.
 */
@Injectable()
export class AffectationValidationService {
  constructor(private readonly prisma: PlanningPrismaService) {}

  /** Normalise une entrée : null = libérer la place. */
  normaliser(brute: AffectationBrute): AffectationPlace | null {
    const ref = brute.equipeRefId ?? null;
    const libelle = brute.equipeLibelle?.trim() || null;
    if (ref != null && libelle != null) {
      throw new BadRequestException(
        `Place ${brute.placeId} : renseigner soit une équipe du référentiel, soit un libellé libre, pas les deux`,
      );
    }
    if (ref != null) {
      return { placeId: brute.placeId, type: 'REFERENTIEL', equipeRefId: ref };
    }
    if (libelle != null) {
      if (libelle.length > 100) {
        throw new BadRequestException(
          `Place ${brute.placeId} : libellé libre limité à 100 caractères`,
        );
      }
      return { placeId: brute.placeId, type: 'LIBRE', equipeLibelle: libelle };
    }
    return null;
  }

  /** Affectations actuellement enregistrées sur le graphe (Phase 1). */
  affectationsCourantes(graphe: FormatGraphe): AffectationPlace[] {
    return placesAffectablesPhase1(graphe).flatMap<AffectationPlace>((p) => {
      if (p.equipeRefId != null)
        return [
          { placeId: p.id, type: 'REFERENTIEL', equipeRefId: p.equipeRefId },
        ];
      if (p.equipeLibelle != null)
        return [
          { placeId: p.id, type: 'LIBRE', equipeLibelle: p.equipeLibelle },
        ];
      return [];
    });
  }

  /** 404 si la place n'est pas dans la formule de l'édition, 400 si elle n'est pas affectable. */
  assertPlaceAffectable(graphe: FormatGraphe, placeId: number): void {
    const existe = graphe.groupes.some((g) =>
      g.places.some((p) => p.id === placeId),
    );
    if (!existe) {
      throw new NotFoundException(
        `Place ${placeId} introuvable dans la formule de l'édition ${graphe.editionId}`,
      );
    }
    if (!placesAffectablesPhase1(graphe).some((p) => p.id === placeId)) {
      throw new BadRequestException(
        `Place ${placeId} : seules les places d'origine ALIAS de la phase 1 peuvent recevoir une équipe`,
      );
    }
  }

  /** Valide l'ensemble final des affectations de l'édition. */
  async validerEnsemble(
    graphe: FormatGraphe,
    affectations: AffectationPlace[],
  ): Promise<void> {
    const placesVues = new Set<number>();
    const refsVues = new Set<number>();
    const libellesVus = new Set<string>();

    for (const a of affectations) {
      this.assertPlaceAffectable(graphe, a.placeId);
      if (placesVues.has(a.placeId)) {
        throw new BadRequestException(`Place ${a.placeId} affectée deux fois`);
      }
      placesVues.add(a.placeId);

      if (a.type === 'REFERENTIEL') {
        if (refsVues.has(a.equipeRefId)) {
          throw new ConflictException(
            `L'équipe ${a.equipeRefId} est déjà placée dans une autre poule de l'édition`,
          );
        }
        refsVues.add(a.equipeRefId);
      } else {
        const cle = cleLibelle(a.equipeLibelle);
        if (libellesVus.has(cle)) {
          throw new ConflictException(
            `L'équipe libre « ${a.equipeLibelle} » est déjà placée dans l'édition`,
          );
        }
        libellesVus.add(cle);
      }
    }

    if (refsVues.size > 0) {
      const existantes = await this.prisma.inscEquipeReferentiel.findMany({
        where: { id: { in: [...refsVues] } },
        select: { id: true },
      });
      if (existantes.length !== refsVues.size) {
        const connues = new Set(existantes.map((e) => e.id));
        const inconnues = [...refsVues].filter((id) => !connues.has(id));
        throw new NotFoundException(
          `Équipe(s) du référentiel introuvable(s) : ${inconnues.join(', ')}`,
        );
      }
    }
  }
}
