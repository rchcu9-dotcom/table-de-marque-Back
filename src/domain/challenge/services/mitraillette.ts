/**
 * Mitraillette des gardiens (J2, lot « Saisie du challenge », feature 4) :
 * ordre de passage, file et classement. Domaine pur, partagé par la saisie et
 * la lecture publique.
 * Architecture : docs/specs/challenge-saisie-j2-gardiens-vitesse-et-mitraillette.track.md (Arch A2).
 */

/** Atelier de la trace challenge_saisies : elle seule dit si un gardien est passé. */
export const ATELIER_MITRAILLETTE = 'gardien_mitraillette';
export const BUTS_MIN = 0;
export const BUTS_MAX = 50;

export type EtatMitraillette =
  | { statut: 'A_PASSER' }
  | { statut: 'ABSENT' }
  | { statut: 'SAISI'; buts: number };

export type GardienMitraillette = {
  taJoueurId: number;
  taEquipeId: number;
  numero: number;
  prenom: string;
  nom: string;
  /** null : gammes non saisies au J1. */
  tempsGammesMs: number | null;
  etat: EtatMitraillette;
};

export type ClasseMitraillette<
  T extends GardienMitraillette = GardienMitraillette,
> = {
  gardien: T;
  rang: number;
  buts: number;
  resultatMs: number;
};

export type FileMitraillette = {
  enPiste: number | null;
  suivant: number | null;
  restants: number;
  /** Gardiens dont les buts sont saisis (les absents ne comptent pas). */
  passes: number;
  total: number;
};

export type LigneTraceMitraillette = {
  id: number;
  taJoueurId: number;
  nature: string;
  annuleId: number | null;
  detailsJson: string | null;
};

export type ControleButs =
  | { ok: true; buts: number }
  | { ok: false; code: 'BUTS_INVALIDES'; message: string };

export function controlerButs(v: unknown): ControleButs {
  if (
    typeof v === 'number' &&
    Number.isInteger(v) &&
    v >= BUTS_MIN &&
    v <= BUTS_MAX
  ) {
    return { ok: true, buts: v };
  }
  return {
    ok: false,
    code: 'BUTS_INVALIDES',
    message: `Buts encaissés : un nombre entier de ${BUTS_MIN} à ${BUTS_MAX}.`,
  };
}

/** Gammes du J1 : meilleur temps d'abord, sans temps à la fin ; ordre strict. */
function comparerGammes(
  a: GardienMitraillette,
  b: GardienMitraillette,
): number {
  const ta = a.tempsGammesMs ?? Number.MAX_SAFE_INTEGER;
  const tb = b.tempsGammesMs ?? Number.MAX_SAFE_INTEGER;
  return (
    ta - tb ||
    a.nom.localeCompare(b.nom, 'fr') ||
    a.prenom.localeCompare(b.prenom, 'fr') ||
    a.taJoueurId - b.taJoueurId
  );
}

export function classerGammes<T extends GardienMitraillette>(
  gardiens: T[],
): T[] {
  return [...gardiens].sort(comparerGammes);
}

/** Ordre de passage : du dernier au premier du classement des gammes. */
export function ordreMitraillette<T extends GardienMitraillette>(
  gardiens: T[],
): T[] {
  return classerGammes(gardiens).reverse();
}

/** En piste : le premier « à passer » de l'ordre ; un absent est sauté. */
export function fileMitraillette(
  gardiens: GardienMitraillette[],
): FileMitraillette {
  const aPasser = ordreMitraillette(gardiens).filter(
    (g) => g.etat.statut === 'A_PASSER',
  );
  return {
    enPiste: aPasser[0]?.taJoueurId ?? null,
    suivant: aPasser[1]?.taJoueurId ?? null,
    restants: aPasser.length,
    passes: gardiens.filter((g) => g.etat.statut === 'SAISI').length,
    total: gardiens.length,
  };
}

/** Buts × pénalité, en temps. Toujours calculé à la lecture, jamais stocké. */
export function resultatMitrailletteMs(
  buts: number,
  penaliteButS: number,
): number {
  return buts * penaliteButS * 1000;
}

/** Plus petit temps d'abord ; à égalité, le meilleur temps aux gammes. */
export function classerMitraillette<T extends GardienMitraillette>(
  gardiens: T[],
  penaliteButS: number,
): ClasseMitraillette<T>[] {
  return gardiens
    .flatMap((gardien) =>
      gardien.etat.statut === 'SAISI'
        ? [
            {
              gardien,
              buts: gardien.etat.buts,
              resultatMs: resultatMitrailletteMs(
                gardien.etat.buts,
                penaliteButS,
              ),
            },
          ]
        : [],
    )
    .sort(
      (a, b) =>
        a.resultatMs - b.resultatMs || comparerGammes(a.gardien, b.gardien),
    )
    .map((c, i) => ({ ...c, rang: i + 1 }));
}

function butsDeTrace(detailsJson: string | null): number | null {
  try {
    const d = JSON.parse(detailsJson ?? 'null') as { buts?: unknown } | null;
    const controle = controlerButs(d?.buts);
    return controle.ok ? controle.buts : null;
  } catch {
    return null;
  }
}

/**
 * État par gardien depuis les traces de l'atelier, dans n'importe quel ordre :
 * la dernière saisie non annulée l'emporte. Un gardien sans entrée est à passer.
 */
export function etatDepuisTraces(
  lignes: LigneTraceMitraillette[],
): Map<number, EtatMitraillette> {
  const annulees = new Set(
    lignes.filter((l) => l.nature === 'ANNULATION').map((l) => l.annuleId),
  );
  const etats = new Map<number, EtatMitraillette>();
  for (const l of [...lignes].sort((a, b) => a.id - b.id)) {
    if (l.nature === 'ANNULATION' || annulees.has(l.id)) continue;
    if (l.nature === 'ABSENT') {
      etats.set(l.taJoueurId, { statut: 'ABSENT' });
    } else if (l.nature === 'RESULTAT') {
      const buts = butsDeTrace(l.detailsJson);
      etats.set(
        l.taJoueurId,
        buts === null ? { statut: 'A_PASSER' } : { statut: 'SAISI', buts },
      );
    } else {
      etats.set(l.taJoueurId, { statut: 'A_PASSER' });
    }
  }
  return etats;
}
