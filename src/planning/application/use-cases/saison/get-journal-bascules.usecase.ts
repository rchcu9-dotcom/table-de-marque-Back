import { Injectable } from '@nestjs/common';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import {
  BasculeSaisonDto,
  toBasculeSaisonDto,
} from '../../dto/saison/bascule-saison.dto';

/** Journal des bascules d'une édition (B12), du plus récent au plus ancien, sans les blobs. */
@Injectable()
export class GetJournalBasculesUseCase {
  constructor(private readonly basculeRepo: BasculeSaisonRepository) {}

  async execute(editionId: number): Promise<BasculeSaisonDto[]> {
    return (await this.basculeRepo.journal(editionId)).map(toBasculeSaisonDto);
  }
}
