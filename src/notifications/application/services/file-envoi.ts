/** Réveil au plus tard : reprend les essais laissés par une autre instance. */
export const REVEIL_MAX_MS = 60_000;
export const REVEIL_MIN_MS = 50;
/** Après une erreur de base : 5 s, puis le double à chaque échec, sans dépasser REVEIL_MAX_MS. */
const REPRISE_APRES_ERREUR_MS = 5_000;

export type TravailFile = {
  /** Faux : la file ne démarre pas de passage. */
  autorise: () => boolean;
  /** Envoie tout ce qui est dû. */
  traiter: () => Promise<void>;
  /** Délai avant le prochain passage. */
  prochainReveil: () => Promise<number>;
  surErreur: (err: unknown) => void;
};

/** Boucle d'une voie : un seul passage à la fois, puis une minuterie jusqu'au suivant. */
export class FileEnvoi {
  private minuterie?: NodeJS.Timeout;
  private enCours = false;
  private aRefaire = false;
  private arretee = false;
  private echecsDeSuite = 0;

  constructor(private readonly travail: TravailFile) {}

  arreter(): void {
    this.arretee = true;
    clearTimeout(this.minuterie);
  }

  /** Retour immédiat. */
  declencher(): void {
    if (this.arretee || !this.travail.autorise()) return;
    if (this.enCours) {
      this.aRefaire = true;
      return;
    }
    void this.passer();
  }

  private async passer(): Promise<void> {
    this.enCours = true;
    let delai = REVEIL_MAX_MS;
    try {
      do {
        this.aRefaire = false;
        await this.travail.traiter();
      } while (this.aRefaire && !this.arretee);
      delai = await this.travail.prochainReveil();
      this.echecsDeSuite = 0;
    } catch (err) {
      delai = Math.min(
        REVEIL_MAX_MS,
        REPRISE_APRES_ERREUR_MS * 2 ** this.echecsDeSuite,
      );
      this.echecsDeSuite++;
      this.travail.surErreur(err);
    } finally {
      this.enCours = false;
    }
    if (this.arretee) return;
    // Un envoi est arrivé pendant le calcul du réveil : ne pas le faire attendre.
    if (this.aRefaire) delai = REVEIL_MIN_MS;
    clearTimeout(this.minuterie);
    this.minuterie = setTimeout(() => this.declencher(), delai);
    this.minuterie.unref();
  }
}
