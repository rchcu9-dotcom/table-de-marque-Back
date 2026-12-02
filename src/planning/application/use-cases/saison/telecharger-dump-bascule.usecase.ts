import { Injectable, NotFoundException } from '@nestjs/common';
import { gunzipSync } from 'zlib';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import { chargerBascule } from './bascule-chargement';

export type FichierDump = {
  contenu: Buffer;
  nomFichier: string;
  contentType: string;
};

/**
 * Téléchargement du dump **stocké** de la bascule (B6), jamais une seconde
 * lecture des tables : JSON décompressé par défaut, gzip brut sur demande.
 */
@Injectable()
export class TelechargerDumpBasculeUseCase {
  constructor(private readonly basculeRepo: BasculeSaisonRepository) {}

  async execute(
    editionId: number,
    basculeId: number,
    gzip = false,
  ): Promise<FichierDump> {
    await chargerBascule(this.basculeRepo, editionId, basculeId);
    const dump = await this.basculeRepo.lireDump(basculeId);
    if (!dump)
      throw new NotFoundException(
        `Aucun dump stocké pour la bascule ${basculeId}`,
      );
    if (gzip) {
      return {
        contenu: dump.contenu,
        nomFichier: `${dump.nomFichier}.gz`,
        contentType: 'application/gzip',
      };
    }
    return {
      contenu: gunzipSync(dump.contenu),
      nomFichier: dump.nomFichier,
      contentType: 'application/json; charset=utf-8',
    };
  }
}
