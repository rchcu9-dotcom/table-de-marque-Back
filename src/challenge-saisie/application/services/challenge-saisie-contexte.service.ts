import { Inject, Injectable } from '@nestjs/common';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  cleSaisie,
  type DernieresSaisies,
  type JoueurTa,
} from '../../domain/repositories/challenge-saisie.repository';
import { ATELIERS_SAISIE_GARDIEN } from '../../domain/atelier-saisie';
import {
  construireFicheGardien,
  type FicheGardien,
} from '../../domain/fiche-gardien';
import { erreurs } from '../challenge-saisie.errors';

export type ContexteSaisie = { editionId: number; saisieOuverte: boolean };

/** Préconditions communes aux routes de saisie, et construction des fiches. */
@Injectable()
export class ChallengeSaisieContexteService {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
  ) {}

  /** Lecture : table présente et édition active (la saisie peut être fermée). */
  async pourLecture(): Promise<ContexteSaisie> {
    if (!(await this.repo.tableDisponible())) throw erreurs.indisponible();
    const edition = await this.repo.editionActive();
    if (!edition) throw erreurs.aucuneEdition();
    return {
      editionId: edition.id,
      saisieOuverte: edition.etape === 'TOURNOI_DEMARRE',
    };
  }

  /** Écriture : en plus, l'édition active doit être TOURNOI_DEMARRE. */
  async pourEcriture(): Promise<ContexteSaisie> {
    const ctx = await this.pourLecture();
    if (!ctx.saisieOuverte) throw erreurs.nonDemarre();
    return ctx;
  }

  ficheGardien(joueur: JoueurTa, dernieres: DernieresSaisies): FicheGardien {
    return construireFicheGardien({
      taJoueurId: joueur.id,
      numero: joueur.numero,
      prenom: joueur.prenom,
      nom: joueur.nom,
      tempsRetenus: {
        gardien_gammes: joueur.gardienTimeAtelier,
        gardien_vitesse: joueur.gardienTimeVitesse,
      },
      dernieres: Object.fromEntries(
        ATELIERS_SAISIE_GARDIEN.flatMap((a) => {
          const d = dernieres.get(cleSaisie(joueur.id, a));
          return d ? [[a, d]] : [];
        }),
      ),
    });
  }

  /** Fiche relue après écriture (temps retenu et trace à jour). */
  async relireFiche(
    editionId: number,
    taJoueurId: number,
  ): Promise<FicheGardien> {
    const joueur = await this.repo.lireJoueur(taJoueurId);
    if (!joueur) throw erreurs.joueurInconnu(taJoueurId);
    const dernieres = await this.repo.dernieresSaisies(editionId, [taJoueurId]);
    return this.ficheGardien(joueur, dernieres);
  }
}
