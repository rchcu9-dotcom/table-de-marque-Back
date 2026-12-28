import { atelierSaisi } from '@/domain/challenge/services/atelier-saisi';
import {
  ATELIERS_SAISIE_CHAMP,
  resultatGlisseMs,
  type AtelierSaisieChamp,
} from './atelier-saisie';
import type { DerniereSaisie } from './fiche-gardien';
import {
  cleSaisie,
  type DernieresSaisies,
  type JoueurTa,
} from './repositories/challenge-saisie.repository';

export type StatutAtelierChamp = 'A_PASSER' | 'SAISI' | 'ABSENT';
export type EtatAtelierChamp = {
  statut: StatutAtelierChamp;
  saisieId: number | null;
};

export type FicheJoueur = {
  taJoueurId: number;
  numero: number;
  prenom: string;
  nom: string;
  vitesse: EtatAtelierChamp & { tempsMs: number | null };
  tir: EtatAtelierChamp & {
    tirs: [number, number, number] | null;
    total: number | null;
  };
  glisse: EtatAtelierChamp & {
    tempsMs: number | null;
    portes: number | null;
    resultatMs: number | null;
  };
  /** Chaque atelier SAISI ou ABSENT. */
  passe: boolean;
};

/** Projection vers la règle unique « saisi ≠ 0 » (atelier-saisi.ts). */
function perfs(j: JoueurTa) {
  return {
    POSITION: j.position,
    TIME_VITESSE: j.timeVitesse,
    TIME_SLALOM: j.timeSlalom,
    TIR1: j.tir1,
    TIR2: j.tir2,
    TIR3: j.tir3,
    GARDIEN_TIME_VITESSE: j.gardienTimeVitesse,
    GARDIEN_TIME_ATELIER: j.gardienTimeAtelier,
  };
}

function etat(
  saisi: boolean,
  derniere: DerniereSaisie | undefined,
): EtatAtelierChamp {
  if (saisi) {
    return {
      statut: 'SAISI',
      saisieId: derniere?.nature === 'RESULTAT' ? derniere.saisieId : null,
    };
  }
  if (derniere?.nature === 'ABSENT') {
    return { statut: 'ABSENT', saisieId: derniere.saisieId };
  }
  return { statut: 'A_PASSER', saisieId: null };
}

export function construireFicheJoueur(
  j: JoueurTa,
  dernieres: DernieresSaisies,
  penalitePorteS: number,
): FicheJoueur {
  const p = perfs(j);
  const d = (a: AtelierSaisieChamp) => dernieres.get(cleSaisie(j.id, a));
  const v = etat(atelierSaisi(p, 'vitesse'), d('vitesse'));
  const t = etat(atelierSaisi(p, 'tir'), d('tir'));
  const g = etat(atelierSaisi(p, 'glisse'), d('glisse'));
  const tirs =
    t.statut === 'SAISI'
      ? ([j.tir1 ?? 0, j.tir2 ?? 0, j.tir3 ?? 0] as [number, number, number])
      : null;
  const portes = g.statut === 'SAISI' ? Math.max(0, j.nbPortes ?? 0) : null;
  const fiche: FicheJoueur = {
    taJoueurId: j.id,
    numero: j.numero,
    prenom: j.prenom,
    nom: j.nom,
    vitesse: { ...v, tempsMs: v.statut === 'SAISI' ? j.timeVitesse : null },
    tir: { ...t, tirs, total: tirs ? tirs[0] + tirs[1] + tirs[2] : null },
    glisse: {
      ...g,
      tempsMs: g.statut === 'SAISI' ? j.timeSlalom : null,
      portes,
      resultatMs:
        g.statut === 'SAISI'
          ? resultatGlisseMs(j.timeSlalom, portes ?? 0, penalitePorteS)
          : null,
    },
    passe: false,
  };
  fiche.passe = ATELIERS_SAISIE_CHAMP.every(
    (a) => fiche[a].statut !== 'A_PASSER',
  );
  return fiche;
}

export function joueursChampPasses(
  fiches: Pick<FicheJoueur, 'passe'>[],
): boolean {
  return fiches.every((f) => f.passe);
}

export function etatAtelierChamp(
  fiche: FicheJoueur,
  atelier: AtelierSaisieChamp,
): EtatAtelierChamp {
  return fiche[atelier];
}
