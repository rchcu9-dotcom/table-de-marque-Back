import { Injectable } from '@nestjs/common';
import {
  ChallengeFinalesVitesseReader,
  type EtatFinalesVitesse,
} from '@/domain/challenge/repositories/challenge-finales-vitesse.repository';
import {
  DISCIPLINE_VITESSE_GARDIENS,
  type CreneauChallengeJour,
  type DisciplineFinale,
} from '@/domain/challenge/services/finales-vitesse';

@Injectable()
export class InMemoryChallengeFinalesVitesseReader extends ChallengeFinalesVitesseReader {
  constructor(
    private readonly etat: EtatFinalesVitesse | null = null,
    private readonly creneaux: CreneauChallengeJour[] = [],
    private readonly etatGardiens: EtatFinalesVitesse | null = null,
  ) {
    super();
  }

  lireEtat(discipline?: DisciplineFinale): Promise<EtatFinalesVitesse | null> {
    return Promise.resolve(
      discipline === DISCIPLINE_VITESSE_GARDIENS
        ? this.etatGardiens
        : this.etat,
    );
  }

  lireCreneauxChallenge(): Promise<CreneauChallengeJour[]> {
    return Promise.resolve(this.creneaux);
  }
}
