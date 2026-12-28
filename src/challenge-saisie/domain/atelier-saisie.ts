import type { AtelierJ1 } from '@/domain/challenge/services/atelier-saisi';
import type { ATELIER_MITRAILLETTE } from '@/domain/challenge/services/mitraillette';

/**
 * Ateliers saisis depuis l'écran Challenge de la table de marque
 * (lot « Saisie du challenge », socle défini dans
 * docs/specs/challenge-saisie-j1-ateliers-gardiens.track.md, Arch A1-A2).
 *
 * Feature 2 : seuls les ateliers gardiens sont saisissables. Les ateliers de
 * champ (`vitesse`, `tir`, `glisse`) sont déclarés pour le stockage commun de
 * la trace (`challenge_saisies.atelier`) ; leur saisie relève de la feature 1.
 */
export const ATELIERS_SAISIE_GARDIEN = [
  'gardien_gammes',
  'gardien_vitesse',
] as const;
export type AtelierSaisieGardien = (typeof ATELIERS_SAISIE_GARDIEN)[number];

export const ATELIERS_SAISIE_CHAMP = ['vitesse', 'tir', 'glisse'] as const;
export type AtelierSaisieChamp = (typeof ATELIERS_SAISIE_CHAMP)[number];

/**
 * Mitraillette du J2 : hors d'ATELIERS_SAISIE_GARDIEN, qui pilote les fiches
 * du J1 et la règle « passage terminable ».
 */
export type AtelierSaisie =
  | AtelierSaisieGardien
  | AtelierSaisieChamp
  | typeof ATELIER_MITRAILLETTE;

export function estAtelierGardien(a: string): a is AtelierSaisieGardien {
  return (ATELIERS_SAISIE_GARDIEN as readonly string[]).includes(a);
}

/** Bornes de plausibilité (decisions.json : 8-90 s gammes, 8-60 s vitesse). */
export const BORNES_TEMPS_MS: Record<
  AtelierSaisieGardien,
  { min: number; max: number }
> = {
  gardien_gammes: { min: 8_000, max: 90_000 },
  gardien_vitesse: { min: 8_000, max: 60_000 },
};

/** Pont vers la règle de lecture publique (`atelier-saisi.ts`). */
export const ATELIER_J1_PUBLIC: Record<AtelierSaisieGardien, AtelierJ1> = {
  gardien_gammes: 'gardien_arret',
  gardien_vitesse: 'gardien_vitesse',
};

/**
 * Colonnes `ta_joueurs` du résultat retenu. « Gammes chronométrées » remplace
 * l'ancien « Arrêt gardien » : mêmes colonnes ATELIER, sans toucher à
 * GARDIEN_NB_BUT ni au total (mitraillette J2, feature 4).
 */
export const COLONNES_TA: Record<
  AtelierSaisieGardien,
  {
    time: 'gardienTimeAtelier' | 'gardienTimeVitesse';
    temps: 'gardienTempsAtelier' | 'gardienTempsVitesse';
  }
> = {
  gardien_gammes: { time: 'gardienTimeAtelier', temps: 'gardienTempsAtelier' },
  gardien_vitesse: { time: 'gardienTimeVitesse', temps: 'gardienTempsVitesse' },
};

export type SourceTemps = 'CHRONO' | 'MANUEL';
export const SOURCES_TEMPS: readonly SourceTemps[] = ['CHRONO', 'MANUEL'];

export type NatureSaisie = 'RESULTAT' | 'ABSENT' | 'PRESENT' | 'ANNULATION';

export type ControleTemps =
  | { ok: true }
  | {
      ok: false;
      code: 'TEMPS_INVALIDE' | 'TEMPS_HORS_BORNES';
      message: string;
    };

/** Contrôle d'un temps gardien (ms entières, dans les bornes de l'atelier). */
export function controlerTemps(
  atelier: AtelierSaisieGardien,
  tempsMs: unknown,
): ControleTemps {
  if (
    typeof tempsMs !== 'number' ||
    !Number.isFinite(tempsMs) ||
    !Number.isInteger(tempsMs)
  ) {
    return {
      ok: false,
      code: 'TEMPS_INVALIDE',
      message: 'Temps attendu en secondes, par exemple 14,66.',
    };
  }
  const { min, max } = BORNES_TEMPS_MS[atelier];
  if (tempsMs < min || tempsMs > max) {
    return {
      ok: false,
      code: 'TEMPS_HORS_BORNES',
      message: `Vérifie la saisie (entre ${min / 1000} et ${max / 1000} s).`,
    };
  }
  return { ok: true };
}

// ===== Ateliers de champ (feature 1, Arch A2) =====

/** Ordre imposé des ateliers de champ : 1. Vitesse, 2. Tir, 3. Glisse & crosse. */
export function estAtelierChamp(a: string): a is AtelierSaisieChamp {
  return (ATELIERS_SAISIE_CHAMP as readonly string[]).includes(a);
}

export const BORNES_TEMPS_CHAMP_MS: Record<
  'vitesse' | 'glisse',
  { min: number; max: number }
> = {
  vitesse: { min: 8_000, max: 60_000 },
  glisse: { min: 8_000, max: 90_000 },
};
export const PORTES_MIN = 0;
export const PORTES_MAX = 10;
export const TIR_VALEURS = [0, 1, 2, 3] as const;

/** Pénalités de l'édition (secondes entières). NULL en base = défaut de la spec. */
export const PENALITE_DEFAUT_S = 5;
export const PENALITE_MIN_S = 0;
export const PENALITE_MAX_S = 30;

export type ResultatChamp =
  | { atelier: 'vitesse'; tempsMs: number; source: SourceTemps }
  | { atelier: 'tir'; tirs: [number, number, number] }
  | { atelier: 'glisse'; tempsMs: number; portes: number; source: SourceTemps };

export type CodeControleChamp =
  | 'TEMPS_INVALIDE'
  | 'TEMPS_HORS_BORNES'
  | 'TIRS_INCOMPLETS'
  | 'PORTES_HORS_BORNES';

export type ControleChamp =
  | { ok: true; valeur: ResultatChamp }
  | { ok: false; code: CodeControleChamp; message: string };

const MESSAGE_FORMAT_TEMPS = 'Temps attendu en secondes, par exemple 14,66.';

function controlerTempsChamp(
  atelier: 'vitesse' | 'glisse',
  tempsMs: unknown,
): { ok: true } | { ok: false; code: CodeControleChamp; message: string } {
  if (
    typeof tempsMs !== 'number' ||
    !Number.isFinite(tempsMs) ||
    !Number.isInteger(tempsMs)
  ) {
    return { ok: false, code: 'TEMPS_INVALIDE', message: MESSAGE_FORMAT_TEMPS };
  }
  const { min, max } = BORNES_TEMPS_CHAMP_MS[atelier];
  if (tempsMs < min || tempsMs > max) {
    return {
      ok: false,
      code: 'TEMPS_HORS_BORNES',
      message: `Vérifie la saisie (entre ${min / 1000} et ${max / 1000} s).`,
    };
  }
  return { ok: true };
}

/** Contrôles de saisie de la spec §2, par atelier de champ. */
export function controlerResultatChamp(
  atelier: AtelierSaisieChamp,
  saisie: {
    tempsMs?: unknown;
    source?: unknown;
    tirs?: unknown;
    portes?: unknown;
  },
): ControleChamp {
  const source: SourceTemps = saisie.source === 'MANUEL' ? 'MANUEL' : 'CHRONO';
  if (atelier === 'tir') {
    const tirs = saisie.tirs;
    const valides =
      Array.isArray(tirs) &&
      tirs.length === 3 &&
      tirs.every(
        (t) =>
          typeof t === 'number' &&
          (TIR_VALEURS as readonly number[]).includes(t),
      );
    if (!valides) {
      return {
        ok: false,
        code: 'TIRS_INCOMPLETS',
        message: 'Les 3 tirs doivent être notés (0, 1, 2 ou 3).',
      };
    }
    return {
      ok: true,
      valeur: {
        atelier,
        tirs: [...(tirs as number[])] as [number, number, number],
      },
    };
  }
  const temps = controlerTempsChamp(atelier, saisie.tempsMs);
  if (!temps.ok) return temps;
  const tempsMs = saisie.tempsMs as number;
  if (atelier === 'vitesse') {
    return { ok: true, valeur: { atelier, tempsMs, source } };
  }
  const portes = saisie.portes ?? 0;
  if (
    typeof portes !== 'number' ||
    !Number.isInteger(portes) ||
    portes < PORTES_MIN ||
    portes > PORTES_MAX
  ) {
    return {
      ok: false,
      code: 'PORTES_HORS_BORNES',
      message: `Portes manquées : de ${PORTES_MIN} à ${PORTES_MAX}.`,
    };
  }
  return { ok: true, valeur: { atelier, tempsMs, portes, source } };
}

/** Résultat retenu de la glisse : temps brut + portes × pénalité (jamais stocké). */
export function resultatGlisseMs(
  tempsMs: number,
  portes: number,
  penalitePorteS: number,
): number {
  return tempsMs + Math.max(0, portes) * penalitePorteS * 1000;
}

/** Pénalité lue en base (NULL, absente ou invalide → défaut). */
export function penaliteOuDefaut(v: unknown): number {
  const n = typeof v === 'bigint' ? Number(v) : v;
  return typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= PENALITE_MIN_S &&
    n <= PENALITE_MAX_S
    ? n
    : PENALITE_DEFAUT_S;
}
