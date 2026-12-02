/**
 * Équipe d'une simulation :
 * - `real:<taEquipeId>`  : équipe réelle déjà synchronisée dans ta_equipes ;
 * - `ref:<equipeRefId>`  : équipe réelle du référentiel, pas encore synchronisée (equipeId null) ;
 * - `libre:<placeId>`    : équipe libre placée à la main, nommée seulement (equipeId null) ;
 * - `fictive:<n>`        : complément en mémoire uniquement, jamais persisté.
 */
export class EquipeSimulation {
  constructor(
    public readonly ref: string, // clé stable pour la durée de la simulation
    public readonly nom: string,
    public readonly fictive: boolean,
    public readonly equipeId: number | null, // TaEquipe.id réel, null si fictive ou non synchronisée
    public readonly equipeRefId: number | null = null, // InscEquipeReferentiel.id si connu
  ) {}
}
