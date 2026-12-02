import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { startWith, take } from 'rxjs/operators';

type MatchStreamEvent = {
  type: 'matches';
  diff: {
    changed: boolean;
    added: string[];
    updated: string[];
    removed: string[];
  };
  matches: any[];
  timestamp: number;
};

export type MatchLiveStreamEvent = {
  type: 'match-live';
  numMatch: number;
  etat: string;
  tempsEcouleSecondes: number;
  chronoEnCours: boolean;
  chronoDerniereMajAt: string | null;
  score1: number;
  score2: number;
  timestamp: number;
};

/**
 * État complet de la préparation d'un match (appel des équipes, feuilles,
 * arbitres). Diffusé sur le flux public : ne porte aucune identité d'opérateur.
 */
export type MatchPreparationStreamEvent = {
  type: 'match-preparation';
  numMatch: number;
  equipe1: { connue: boolean; appeleeAt: string | null };
  equipe2: { connue: boolean; appeleeAt: string | null };
  feuillesVerifiees: boolean;
  arbitresPresents: boolean;
  complete: boolean;
  updatedAt: string | null;
  timestamp: number;
};

/**
 * Un résultat vient d'être validé ou rouvert (spec tdm-validation-resultat-et-impact
 * §2.2) : classement et places de l'agenda ont changé. Diffusé sur le flux public, il
 * ne porte ni initiales, ni motif, ni utilisateur. Émis avec `retain: false`.
 */
export type ResultatMatchStreamEvent = {
  type: 'resultat-match';
  numMatch: number;
  action: 'VALIDER' | 'ROUVRIR';
  pouleCode: string | null;
  /** Matchs dont une place (équipe) a changé. */
  matchsModifies: number[];
  timestamp: number;
};

type AnyStreamEvent =
  | MatchStreamEvent
  | MatchLiveStreamEvent
  | MatchPreparationStreamEvent
  | ResultatMatchStreamEvent;

type ObserveOptions = {
  replayLast?: boolean;
  completeAfterFirst?: boolean;
};

type EmitOptions = {
  /**
   * false : l'événement n'est pas rejoué aux nouveaux abonnés (il ne remplace
   * pas `lastEvent`). Sert aux événements ponctuels, pour qu'un client qui se
   * connecte reçoive toujours le dernier état utile (la liste des matchs).
   */
  retain?: boolean;
};

@Injectable()
export class MatchStreamService {
  private readonly subject = new Subject<AnyStreamEvent>();
  private lastEvent?: AnyStreamEvent;

  emit(event: AnyStreamEvent, options?: EmitOptions) {
    if (options?.retain ?? true) {
      this.lastEvent = event;
    }
    this.subject.next(event);
  }

  observe(options?: ObserveOptions): Observable<AnyStreamEvent> {
    const replay = options?.replayLast ?? false;
    const completeAfterFirst = options?.completeAfterFirst ?? false;

    let stream = this.subject.asObservable();
    if (replay && this.lastEvent) {
      stream = stream.pipe(startWith(this.lastEvent));
    }
    if (completeAfterFirst) {
      stream = stream.pipe(take(1));
    }
    return stream;
  }
}
