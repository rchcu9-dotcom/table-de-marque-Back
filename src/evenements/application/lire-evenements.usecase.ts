import { Injectable } from '@nestjs/common';
import { PrismaEvenementsRepository } from '../infrastructure/prisma-evenements.repository';
import { LIMITE_DEFAUT, LireEvenementsDto } from './dto/lire-evenements.dto';
import { EvenementV1, versEvenementV1 } from './evenement-v1';

/**
 * Retard de lecture : deux transactions simultanées peuvent être validées dans le désordre
 * des id ; sans ce délai, un client à curseur sauterait la plus lente.
 */
export const DELAI_VISIBILITE_MS = 2_000;

export type PageEvenements = {
  evenements: EvenementV1[];
  curseur: number;
  suite: boolean;
};

@Injectable()
export class LireEvenementsUseCase {
  constructor(private readonly repo: PrismaEvenementsRepository) {}

  async execute(params: LireEvenementsDto): Promise<PageEvenements> {
    const limite = params.limite ?? LIMITE_DEFAUT;
    const apres = params.apres ?? 0;
    const seuil = Date.now() - DELAI_VISIBILITE_MS;

    const lignes = await this.repo.lire({
      numMatch: params.numMatch,
      apres,
      limite: limite + 1,
    });
    // On s'arrête au premier événement trop récent, au lieu de le filtrer : l'ordre des id
    // et celui de enregistreAt peuvent différer de quelques millisecondes.
    const tropRecent = lignes.findIndex(
      (l) => l.enregistreAt.getTime() > seuil,
    );
    const visibles = tropRecent === -1 ? lignes : lignes.slice(0, tropRecent);
    const page = visibles.slice(0, limite);

    return {
      evenements: page.map(versEvenementV1),
      curseur: page.at(-1)?.id ?? apres,
      suite: visibles.length > limite,
    };
  }
}
