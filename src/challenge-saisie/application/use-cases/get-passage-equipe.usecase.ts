import { Inject, Injectable } from '@nestjs/common';
import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  CHALLENGE_SAISIE_REPOSITORY,
  ChallengeSaisieRepository,
  type EtatPassageEquipe,
} from '../../domain/repositories/challenge-saisie.repository';
import {
  fichePassee,
  trierParNumero,
  type FicheGardien,
} from '../../domain/fiche-gardien';
import { passageTerminable } from '../../domain/passage-equipe';
import {
  construireFicheJoueur,
  joueursChampPasses,
  type FicheJoueur,
} from '../../domain/fiche-joueur';
import {
  atelierCourantSuggere,
  filesAteliers,
  trierJoueurs,
  type FileAtelier,
} from '../../domain/file-passage';
import type { StatutPassageEquipe } from '../../domain/fil-equipes';
import type { AtelierSaisieChamp } from '../../domain/atelier-saisie';
import { ChallengeSaisieContexteService } from '../services/challenge-saisie-contexte.service';
import { erreurs } from '../challenge-saisie.errors';

export type PassageEquipeDto = {
  editionId: number;
  saisieOuverte: boolean;
  equipe: { taEquipeId: number; nom: string };
  /** Bloc gardiens (feature 2). */
  gardiens: FicheGardien[];
  /** Joueurs de champ (feature 1), par numéro. */
  joueurs: FicheJoueur[];
  /** Ordre de passage et joueur en piste, par atelier de champ. */
  files: Record<AtelierSaisieChamp, FileAtelier>;
  /** Premier atelier qui a encore des joueurs à passer (null : tous passés). */
  atelierSuggere: AtelierSaisieChamp | null;
  parametres: { penalitePorteS: number };
  statut: StatutPassageEquipe;
  /** Règle « Terminer le passage » côté back, qui fait foi (joueurs et gardiens). */
  terminable: boolean;
  /** N° des joueurs et gardiens qui bloquent « Terminer le passage ». */
  manquants: { joueurs: number[]; gardiens: number[] };
};

@Injectable()
export class GetPassageEquipeUseCase {
  constructor(
    @Inject(CHALLENGE_SAISIE_REPOSITORY)
    private readonly repo: ChallengeSaisieRepository,
    private readonly contexte: ChallengeSaisieContexteService,
  ) {}

  async execute(taEquipeId: number): Promise<PassageEquipeDto> {
    const ctx = await this.contexte.pourLecture();
    return this.construire(ctx, taEquipeId);
  }

  /** Construction sans revérifier le contexte (après une écriture). */
  async construire(
    ctx: { editionId: number; saisieOuverte: boolean },
    taEquipeId: number,
  ): Promise<PassageEquipeDto> {
    const equipe = await this.repo.lireEquipe(taEquipeId);
    if (!equipe) throw erreurs.equipeInconnue(taEquipeId);
    const tous = await this.repo.listerJoueursEquipe(taEquipeId);
    const gardiensTa = tous.filter((j) => estGardien({ POSITION: j.position }));
    const champTa = tous.filter((j) => !estGardien({ POSITION: j.position }));
    const [dernieres, parametres, passages] = await Promise.all([
      this.repo.dernieresSaisies(
        ctx.editionId,
        tous.map((j) => j.id),
      ),
      this.repo.lireParametres(ctx.editionId),
      this.lirePassagesSiDisponibles(ctx.editionId),
    ]);
    const gardiens = trierParNumero(
      gardiensTa.map((g) => this.contexte.ficheGardien(g, dernieres)),
    );
    const joueurs = trierJoueurs(
      champTa.map((j) =>
        construireFicheJoueur(j, dernieres, parametres.penalitePorteS),
      ),
    );
    const files = filesAteliers(joueurs);
    const etat = passages.get(taEquipeId);
    const commence = dernieres.size > 0;
    const statut: StatutPassageEquipe = etat?.termineeA
      ? 'TERMINEE'
      : commence
        ? 'EN_COURS'
        : etat?.appeleeA
          ? 'APPELEE'
          : 'A_VENIR';
    return {
      editionId: ctx.editionId,
      saisieOuverte: ctx.saisieOuverte,
      equipe: { taEquipeId: equipe.id, nom: equipe.nom },
      gardiens,
      joueurs,
      files,
      atelierSuggere: atelierCourantSuggere(files),
      parametres: { penalitePorteS: parametres.penalitePorteS },
      statut,
      terminable: passageTerminable({
        gardiens,
        joueursChampPasses: joueursChampPasses(joueurs),
      }),
      manquants: {
        joueurs: joueurs.filter((j) => !j.passe).map((j) => j.numero),
        gardiens: gardiens.filter((g) => !fichePassee(g)).map((g) => g.numero),
      },
    };
  }

  private async lirePassagesSiDisponibles(
    editionId: number,
  ): Promise<Map<number, EtatPassageEquipe>> {
    if (!(await this.repo.passagesDisponibles())) return new Map();
    return this.repo.lirePassages(editionId);
  }
}
