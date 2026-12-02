import { Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { gzipSync } from 'zlib';
import { PlanningPrismaService } from '../../../infrastructure/persistence/planning-prisma.service';
import { EditionResolverService } from '@/inscription/application/shared/edition-resolver.service';
import { ExportTaUseCase } from '@/inscription/application/edition/export-ta.usecase';
import {
  SaisonTaGuardService,
  conflitSaison,
} from '../../services/saison-ta-guard.service';
import {
  BasculeSaisonRepository,
  DumpAStocker,
} from '../../../domain/repositories/bascule-saison.repository';
import { SaisonTaRepository } from '../../../domain/repositories/saison-ta.repository';
import {
  envelopper,
  serialiserDump,
  TableTa,
} from '../../../domain/saison/dump-ta';
import {
  BasculeSaisonDto,
  toBasculeSaisonDto,
} from '../../dto/saison/bascule-saison.dto';
import { evaluerBascule } from './bascule-preconditions';

export type Auteur = {
  utilisateurId: number | null;
  auteurEmail: string | null;
};

/** Limite d'une colonne MEDIUMBLOB (B6, risque « taille du dump »). */
export const DUMP_TAILLE_MAX = 16 * 1024 * 1024 - 1;

/**
 * Étape 1 de l'assistant (B5, B6) : crée la bascule (ou reprend celle en cours
 * pour la même édition) et stocke en base le dump gzip des TA_* et des tables
 * que la purge videra. À l'étape DUMP_OK, relancer refait le dump (dump frais).
 */
@Injectable()
export class DemarrerBasculeUseCase {
  constructor(
    private readonly prisma: PlanningPrismaService,
    private readonly editions: EditionResolverService,
    private readonly exportTa: ExportTaUseCase,
    private readonly guard: SaisonTaGuardService,
    private readonly basculeRepo: BasculeSaisonRepository,
    private readonly saisonRepo: SaisonTaRepository,
  ) {}

  async execute(editionId: number, auteur: Auteur): Promise<BasculeSaisonDto> {
    const edition = await this.prisma.inscEdition.findUnique({
      where: { id: editionId },
      select: { id: true, etape: true },
    });
    if (!edition)
      throw new NotFoundException(`Édition ${editionId} introuvable`);

    const [enCours, editionActiveId, derniere] = await Promise.all([
      this.basculeRepo.enCours(),
      this.editions
        .getEditionActive()
        .then((e) => e.id)
        .catch(() => null),
      this.basculeRepo.derniereTerminee(),
    ]);
    const precondition = evaluerBascule({
      editionId,
      etapeEdition: edition.etape,
      editionActiveId,
      enCours,
      editionProprietaireId: derniere?.editionId ?? null,
    });
    if (!precondition.possible) {
      throw conflitSaison(
        precondition.code,
        precondition.raison,
        precondition.details,
      );
    }

    if (enCours && enCours.statut !== 'DUMP_OK') {
      // Purge déjà faite : la reprise renvoie simplement l'état courant.
      return toBasculeSaisonDto(enCours);
    }

    const editionSortanteId = enCours
      ? enCours.editionSortanteId
      : await this.guard.editionProprietaire(null);
    const dump = await this.construireDump(editionId, editionSortanteId);

    const bascule = enCours
      ? await this.basculeRepo.remplacerDump(enCours.id, dump, auteur)
      : await this.basculeRepo.creerAvecDump({
          editionId,
          editionSortanteId,
          ...auteur,
          dump,
        });
    return toBasculeSaisonDto(bascule);
  }

  private async construireDump(
    editionId: number,
    editionSortanteId: number | null,
  ): Promise<DumpAStocker> {
    const maintenant = new Date();
    // Le nom du fichier suit l'édition sortante quand elle est connue (B1), sinon l'entrante.
    const [{ filename, payload }, complements] = await Promise.all([
      this.exportTa.execute(editionSortanteId ?? editionId),
      this.saisonRepo.lireComplements(),
    ]);
    const enveloppe = envelopper({
      editionId,
      editionSortanteId,
      maintenant,
      payload: payload as unknown as Record<TableTa, unknown[]>,
      complements,
    });
    const contenu = gzipSync(Buffer.from(serialiserDump(enveloppe), 'utf8'));
    if (contenu.length > DUMP_TAILLE_MAX) {
      throw conflitSaison(
        'BASCULE_DUMP_TROP_GROS',
        `Le dump compressé fait ${contenu.length} octets, au-delà de la limite de stockage (16 Mo).`,
        { taille: contenu.length },
      );
    }
    const horodatage = maintenant.toISOString().replace(/[:.]/g, '-');
    return {
      contenu,
      sha256: createHash('sha256').update(contenu).digest('hex'),
      taille: contenu.length,
      compteurs: enveloppe.compteurs,
      nomFichier: filename
        .replace(/\.json$/, `-bascule-${horodatage}.json`)
        .slice(0, 150),
    };
  }
}
