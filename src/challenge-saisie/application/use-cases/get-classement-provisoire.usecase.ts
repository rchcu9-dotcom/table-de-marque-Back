import { Inject, Injectable } from '@nestjs/common';
import { Atelier } from '@/domain/challenge/entities/atelier.entity';
import {
  TENTATIVE_ATELIER_REPOSITORY,
  TentativeAtelierRepository,
} from '@/domain/challenge/repositories/tentative-atelier.repository';
import { ClassementService } from '@/domain/challenge/services/classement.service';
import { ATELIER_ID } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
} from '../../domain/repositories/challenge-saisie.repository';
import type { AtelierSaisieChamp } from '../../domain/atelier-saisie';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';

export type ClassementProvisoireLigne = {
  rang: number;
  taJoueurId: number;
  numero: number | null;
  prenom: string;
  nom: string;
  equipe: string;
  /** Temps retenu (ms, pénalités comprises) ou total des tirs. */
  score: number;
};

const ATELIERS: Record<
  AtelierSaisieChamp,
  { type: Atelier['type']; label: string }
> = {
  vitesse: { type: 'vitesse', label: 'Vitesse' },
  tir: { type: 'tir', label: 'Tir' },
  glisse: { type: 'glisse_crosse', label: 'Glisse & crosse' },
};

export const LIMITE_CLASSEMENT_DEFAUT = 5;
const LIMITE_CLASSEMENT_MAX = 50;

/**
 * Classement provisoire d'un atelier de champ, toutes équipes confondues, avec
 * la même règle que le classement public (ClassementService).
 */
@Injectable()
export class GetClassementProvisoireUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
    @Inject(TENTATIVE_ATELIER_REPOSITORY)
    private readonly tentatives: TentativeAtelierRepository,
    private readonly classement: ClassementService,
  ) {}

  async execute(
    atelier: AtelierSaisieChamp,
    limite = LIMITE_CLASSEMENT_DEFAUT,
  ): Promise<ClassementProvisoireLigne[]> {
    await this.contexte.pourLecture();
    const n = Math.min(
      Math.max(1, Math.trunc(limite) || LIMITE_CLASSEMENT_DEFAUT),
      LIMITE_CLASSEMENT_MAX,
    );
    const id = ATELIER_ID[atelier];
    const def = ATELIERS[atelier];
    const tentatives = await this.tentatives.findByAtelier(id);
    const lignes = this.classement
      .compute(new Atelier(id, def.label, def.type, 'J1', 0), tentatives)
      .slice(0, n);
    const noms = new Map<number, string>();
    return Promise.all(
      lignes.map(async (l) => {
        const joueur = await this.repo.lireJoueur(Number(l.joueurId));
        let equipe = '';
        if (joueur) {
          if (!noms.has(joueur.equipeId)) {
            noms.set(
              joueur.equipeId,
              (await this.repo.lireEquipe(joueur.equipeId))?.nom ?? '',
            );
          }
          equipe = noms.get(joueur.equipeId) ?? '';
        }
        return {
          rang: l.ordre,
          taJoueurId: Number(l.joueurId),
          numero: joueur?.numero ?? null,
          prenom: joueur?.prenom ?? '',
          nom: joueur?.nom ?? '',
          equipe,
          score: l.score,
        };
      }),
    );
  }
}
