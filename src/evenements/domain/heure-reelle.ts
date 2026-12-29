import type { Precision } from './evenement-match';

export type PointChrono = {
  type: 'CHRONO_DEMARRE' | 'CHRONO_ARRETE';
  survenuAt: Date;
  tempsJeuSecondes: number;
};

/** Période où le chrono a tourné sans interruption (la dernière peut être en cours). */
export type SegmentChrono = {
  debutAt: Date;
  finAt: Date;
  debutSecondes: number;
  finSecondes: number;
};

/**
 * Couples démarrage → arrêt, dans l'ordre du journal. Un arrêt sans démarrage (match déjà
 * en cours à la livraison) est ignoré. Un démarrage sans arrêt (saisie chrono en marche)
 * forme un dernier segment, borné par `maintenant`.
 */
export function construireSegments(
  points: PointChrono[],
  maintenant: Date,
): SegmentChrono[] {
  const segments: SegmentChrono[] = [];
  let depart: PointChrono | null = null;
  for (const point of points) {
    if (point.type === 'CHRONO_DEMARRE') {
      depart = point;
    } else if (depart) {
      segments.push({
        debutAt: depart.survenuAt,
        finAt: point.survenuAt,
        debutSecondes: depart.tempsJeuSecondes,
        finSecondes: point.tempsJeuSecondes,
      });
      depart = null;
    }
  }
  if (depart) {
    const ecoule = Math.floor(
      (maintenant.getTime() - depart.survenuAt.getTime()) / 1000,
    );
    segments.push({
      debutAt: depart.survenuAt,
      finAt: maintenant,
      debutSecondes: depart.tempsJeuSecondes,
      finSecondes: depart.tempsJeuSecondes + Math.max(0, ecoule),
    });
  }
  return segments;
}

/**
 * Heure réelle d'un but ou d'une pénalité à partir de son temps de jeu (spec §2).
 * Segment le plus récent tel que `début < temps <= fin` : à la frontière de deux segments,
 * l'action est datée de l'arrêt du premier. Sans segment (dont un temps au-delà du chrono
 * courant) : heure d'enregistrement, `SAISIE`.
 */
export function calculerHeureReelle(
  segments: SegmentChrono[],
  tempsJeuSecondes: number,
  enregistreAt: Date,
): { survenuAt: Date; precision: Precision } {
  if (tempsJeuSecondes === 0 && segments[0]?.debutSecondes === 0) {
    return { survenuAt: segments[0].debutAt, precision: 'CHRONO' };
  }
  const segment = segments.findLast(
    (s) =>
      s.debutSecondes < tempsJeuSecondes && tempsJeuSecondes <= s.finSecondes,
  );
  if (!segment) return { survenuAt: enregistreAt, precision: 'SAISIE' };
  // À la fin exacte du segment, l'heure de l'arrêt est connue : plus juste que la formule,
  // car le chrono est tronqué à la seconde.
  if (tempsJeuSecondes === segment.finSecondes) {
    return { survenuAt: segment.finAt, precision: 'CHRONO' };
  }
  return {
    survenuAt: new Date(
      segment.debutAt.getTime() +
        (tempsJeuSecondes - segment.debutSecondes) * 1000,
    ),
    precision: 'CHRONO',
  };
}
