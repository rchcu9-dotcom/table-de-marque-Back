import { Injectable } from '@nestjs/common';
import {
  ChallengeMitrailletteReader,
  type EtatMitraillettePublic,
} from '@/domain/challenge/repositories/challenge-mitraillette.reader';

@Injectable()
export class InMemoryChallengeMitrailletteReader extends ChallengeMitrailletteReader {
  constructor(private readonly etat: EtatMitraillettePublic | null = null) {
    super();
  }

  lireEtat(): Promise<EtatMitraillettePublic | null> {
    return Promise.resolve(this.etat);
  }
}
