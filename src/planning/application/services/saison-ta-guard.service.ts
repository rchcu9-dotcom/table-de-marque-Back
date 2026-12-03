import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  INSCRIPTION_EDITION_JOUR_REPOSITORY,
  InscriptionEditionJourRepository,
} from '../../domain/repositories/inscription-edition-jour.repository';
import { SaisonTaRepository } from '../../domain/repositories/saison-ta.repository';
import { BasculeSaisonRepository } from '../../domain/repositories/bascule-saison.repository';
import { jourDe, plageEdition } from '../../domain/saison/plage-edition';
import {
  DiagnosticSaisonTa,
  LIEN_ASSISTANT_SAISON,
  diagnostiquer,
} from '../../domain/saison/diagnostic-saison';
import { BasculeSaison } from '../../domain/saison/bascule-saison.entity';

/** 409 au corps structuré, lu par le front (bandeau du garde-fou, assistant). */
export function conflitSaison(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code,
    message,
    details,
    lienAssistant: LIEN_ASSISTANT_SAISON,
  });
}

/**
 * Seul point de décision du garde-fou de confirmation (architecture B1–B3),
 * partagé par POST /confirmer et GET /saison/etat.
 */
@Injectable()
export class SaisonTaGuardService {
  constructor(
    @Inject(INSCRIPTION_EDITION_JOUR_REPOSITORY)
    private readonly jours: InscriptionEditionJourRepository,
    private readonly saisonRepo: SaisonTaRepository,
    private readonly basculeRepo: BasculeSaisonRepository,
  ) {}

  /**
   * B1 : une bascule en cours déjà purgée donne la main à son édition (les
   * TA_* sont vides ou à elle) ; sinon la dernière bascule terminée ; sinon
   * null (régime legacy, décidé par les dates).
   */
  async editionProprietaire(
    enCours?: BasculeSaison | null,
  ): Promise<number | null> {
    const courante =
      enCours === undefined ? await this.basculeRepo.enCours() : enCours;
    if (
      courante &&
      (courante.statut === 'PURGEE' ||
        courante.statut === 'EQUIPES_SYNCHRONISEES')
    ) {
      return courante.editionId;
    }
    return (await this.basculeRepo.derniereTerminee())?.editionId ?? null;
  }

  async diagnostiquer(editionId: number): Promise<DiagnosticSaisonTa> {
    const [jours, editionProprietaireId] = await Promise.all([
      this.jours.findByEdition(editionId),
      this.editionProprietaire(),
    ]);
    const plage = plageEdition(jours.map((j) => jourDe(j.date)));
    const statsMatchs = plage ? await this.saisonRepo.statsMatchs(plage) : null;
    return diagnostiquer({
      editionId,
      plage,
      editionProprietaireId,
      statsMatchs,
    });
  }

  /** Lève un 409 structuré si la confirmation mélangerait deux saisons (B3). */
  async assertConfirmationAutorisee(editionId: number): Promise<void> {
    const enCours = await this.basculeRepo.enCours();
    if (
      enCours &&
      enCours.editionId === editionId &&
      enCours.statut === 'PURGEE'
    ) {
      throw conflitSaison(
        'BASCULE_EQUIPES_NON_SYNCHRONISEES',
        'La bascule de saison est en cours : synchronisez les équipes (étape 3 de « Préparer la nouvelle saison ») avant de confirmer le planning.',
        { basculeId: enCours.id },
      );
    }
    const diagnostic = await this.diagnostiquer(editionId);
    if (diagnostic.refus) {
      throw conflitSaison(
        diagnostic.refus.code,
        diagnostic.refus.message,
        diagnostic.refus.details,
      );
    }
  }
}
