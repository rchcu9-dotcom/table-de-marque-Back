import { Injectable, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { gunzipSync } from 'zlib';
import { BasculeSaisonRepository } from '../../../domain/repositories/bascule-saison.repository';
import {
  BasculeConcurrenteError,
  SaisonTaRepository,
} from '../../../domain/repositories/saison-ta.repository';
import { TaCacheInvalidator } from '../../../domain/repositories/ta-cache-invalidator';
import {
  DumpInvalideError,
  EnveloppeDumpTa,
  tablesModifiees,
  verifierEnveloppe,
} from '../../../domain/saison/dump-ta';
import { conflitSaison } from '../../services/saison-ta-guard.service';
import { PlanningSimulationCacheService } from '../../services/planning-simulation-cache.service';
import {
  BasculeSaisonDto,
  toBasculeSaisonDto,
} from '../../dto/saison/bascule-saison.dto';
import { chargerBascule } from './bascule-chargement';
import { Auteur } from './demarrer-bascule.usecase';
import { NettoyagePushService } from '@/notifications/application/services/nettoyage-push.service';

/**
 * Étape 2 (B7) : purge des tables de la saison sortante, refusée tant que le
 * dump stocké n'est pas relu et vérifié (sha256, gunzip, JSON, 5 tables,
 * compteurs = longueurs = comptes actuels).
 */
@Injectable()
export class PurgerSaisonUseCase {
  constructor(
    private readonly basculeRepo: BasculeSaisonRepository,
    private readonly saisonRepo: SaisonTaRepository,
    private readonly caches: TaCacheInvalidator,
    private readonly simulationCache: PlanningSimulationCacheService,
    @Optional() private readonly notifications?: NettoyagePushService,
  ) {}

  async execute(
    editionId: number,
    basculeId: number,
    auteur: Auteur,
  ): Promise<BasculeSaisonDto> {
    await chargerBascule(this.basculeRepo, editionId, basculeId, ['DUMP_OK']);
    await this.verifierDump(basculeId);

    try {
      await this.saisonRepo.purger(basculeId, auteur);
    } catch (err) {
      if (err instanceof BasculeConcurrenteError) {
        throw conflitSaison('BASCULE_ETAPE_HORS_ORDRE', err.message, {
          basculeId,
        });
      }
      throw err;
    }

    // Hors transaction et hors dump : ne peut pas faire échouer la purge (ADR-010).
    await this.notifications?.viderTout();
    this.simulationCache.clear(editionId);
    await this.caches.invaliderTout();
    const bascule = await chargerBascule(
      this.basculeRepo,
      editionId,
      basculeId,
    );
    return toBasculeSaisonDto(bascule);
  }

  private async verifierDump(basculeId: number): Promise<void> {
    const dump = await this.basculeRepo.lireDump(basculeId);
    const invalide = (raison: string) =>
      conflitSaison(
        'BASCULE_DUMP_INVALIDE',
        `Purge refusée : le dump de la bascule n'est pas exploitable (${raison}). Refaites le dump (étape 1).`,
        { basculeId },
      );
    if (!dump || dump.contenu.length === 0) throw invalide('dump absent');
    if (dump.contenu.length !== dump.taille)
      throw invalide('taille différente de celle enregistrée');
    const sha = createHash('sha256').update(dump.contenu).digest('hex');
    if (sha !== dump.sha256) throw invalide('empreinte sha256 différente');

    let enveloppe: EnveloppeDumpTa;
    try {
      const parse: unknown = JSON.parse(
        gunzipSync(dump.contenu).toString('utf8'),
      );
      verifierEnveloppe(parse);
      enveloppe = parse;
    } catch (err) {
      throw invalide(
        err instanceof DumpInvalideError ? err.message : 'contenu illisible',
      );
    }

    const actuels = await this.saisonRepo.compteurs();
    const modifiees = tablesModifiees(enveloppe.compteurs, actuels);
    if (modifiees.length > 0) {
      throw conflitSaison(
        'BASCULE_DUMP_PERIME',
        `Les tables ont changé depuis le dump (${modifiees.join(', ')}) : refaites le dump avant de purger.`,
        { basculeId, tablesModifiees: modifiees },
      );
    }
  }
}
