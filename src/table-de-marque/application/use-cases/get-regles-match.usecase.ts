import { Injectable } from '@nestjs/common';
import {
  ReglesMatch,
  ReglesMatchService,
} from '../services/regles-match.service';

/** Règles de saisie d'un match (temps réglementaire, durées de pénalité de l'édition). */
@Injectable()
export class GetReglesMatchUseCase {
  constructor(private readonly regles: ReglesMatchService) {}

  execute(numMatch: number): Promise<ReglesMatch> {
    return this.regles.getRegles(numMatch);
  }
}
