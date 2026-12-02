import {
  HttpException,
  Inject,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MATCH_BUT_REPOSITORY,
  MatchButRepository,
} from '../../domain/repositories/match-but.repository';
import {
  MATCH_PENALITE_REPOSITORY,
  MatchPenaliteRepository,
} from '../../domain/repositories/match-penalite.repository';
import { CodeBlocage, ControleSaisieService } from './controle-saisie.service';
import { ReglesMatch } from './regles-match.service';

/** Blocage d'un événement du journal (spec tdm-validation-resultat-et-impact §2.1). */
export type Blocage = {
  code: CodeBlocage;
  message: string;
  cible: { type: 'but' | 'penalite'; id: number };
};

/**
 * Contrôles BLOQUANTS du journal entier, avant validation : mêmes règles que la saisie
 * (ControleSaisieService), appliquées à chaque but et chaque pénalité. Ordre : temps de
 * jeu, puis buts avant pénalités, puis id. Miroir front : controlerJournal (bloquants).
 */
@Injectable()
export class ControleJournalService {
  constructor(
    private readonly controle: ControleSaisieService,
    @Inject(MATCH_BUT_REPOSITORY)
    private readonly butRepo: MatchButRepository,
    @Inject(MATCH_PENALITE_REPOSITORY)
    private readonly penaliteRepo: MatchPenaliteRepository,
  ) {}

  async controlerJournal(
    numMatch: number,
    regles: ReglesMatch,
  ): Promise<Blocage[]> {
    const [buts, penalites] = await Promise.all([
      this.butRepo.findByNumMatch(numMatch),
      this.penaliteRepo.findByNumMatch(numMatch),
    ]);

    const evenements = [
      ...buts.map((b) => ({
        type: 'but' as const,
        id: b.id,
        t: b.tempsJeuSecondes,
        ordre: 0,
        b,
      })),
      ...penalites.map((p) => ({
        type: 'penalite' as const,
        id: p.id,
        t: p.tempsJeuDebut,
        ordre: 1,
        p,
      })),
    ].sort((a, b) => a.t - b.t || a.ordre - b.ordre || a.id - b.id);

    const blocages: Blocage[] = [];
    for (const e of evenements) {
      try {
        if (e.type === 'but') {
          await this.controle.verifierBut(numMatch, e.b, regles);
        } else {
          await this.controle.verifierPenalite(numMatch, e.p, regles);
        }
      } catch (err) {
        const blocage = lireBlocage(err);
        if (!blocage) throw err;
        blocages.push({ ...blocage, cible: { type: e.type, id: e.id } });
      }
    }
    return blocages;
  }
}

function lireBlocage(
  err: unknown,
): { code: CodeBlocage; message: string } | null {
  if (!(err instanceof UnprocessableEntityException)) return null;
  const corps = (err as HttpException).getResponse() as {
    code?: CodeBlocage;
    message?: string;
  };
  return corps?.code
    ? { code: corps.code, message: corps.message ?? '' }
    : null;
}
