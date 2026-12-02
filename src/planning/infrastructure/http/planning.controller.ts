import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { ImporterSimulationUseCase } from '../../application/use-cases/importer-simulation.usecase';
import { Roles } from '@/auth/decorators/roles.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { SimulerPlanningUseCase } from '../../application/use-cases/simuler-planning.usecase';
import { ExporterSimulationUseCase } from '../../application/use-cases/exporter-simulation.usecase';
import { AjusterSimulationUseCase } from '../../application/use-cases/ajuster-simulation.usecase';
import { AjusterActiviteSimulationUseCase } from '../../application/use-cases/ajuster-activite-simulation.usecase';
import { AnnulerAjustementSimulationUseCase } from '../../application/use-cases/annuler-ajustement-simulation.usecase';
import { GetSuggestionsCorrectionUseCase } from '../../application/use-cases/get-suggestions-correction.usecase';
import { ReplacerActivitesEquipeUseCase } from '../../application/use-cases/replacer-activites-equipe.usecase';
import { ConfirmerPlanningUseCase } from '../../application/use-cases/confirmer-planning.usecase';
import { GetVerificationPlanningUseCase } from '../../application/use-cases/get-verification-planning.usecase';
import { SimulerPlanningDto } from '../../application/dto/simuler-planning.dto';
import { AjusterSimulationDto } from '../../application/dto/ajuster-simulation.dto';
import { AjusterActiviteSimulationDto } from '../../application/dto/ajuster-activite-simulation.dto';
import { ConfirmerPlanningDto } from '../../application/dto/confirmer-planning.dto';

@Controller('planning')
@Roles('ORGANISATEUR')
export class PlanningController {
  constructor(
    private readonly simulerPlanning: SimulerPlanningUseCase,
    private readonly exporterSimulation: ExporterSimulationUseCase,
    private readonly ajusterSimulation: AjusterSimulationUseCase,
    private readonly confirmerPlanning: ConfirmerPlanningUseCase,
    private readonly getVerificationPlanning: GetVerificationPlanningUseCase,
    private readonly ajusterActiviteSimulation: AjusterActiviteSimulationUseCase,
    private readonly annulerAjustementSimulation: AnnulerAjustementSimulationUseCase,
    private readonly getSuggestionsCorrection: GetSuggestionsCorrectionUseCase,
    private readonly replacerActivitesEquipe: ReplacerActivitesEquipeUseCase,
    private readonly importerSimulation: ImporterSimulationUseCase,
  ) {}

  @Post(':editionId/simuler')
  simuler(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Body() dto: SimulerPlanningDto,
  ) {
    assertApiWritable();
    return this.simulerPlanning.execute(editionId, dto ?? {});
  }

  @Get(':editionId/simulation/:id/export')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header(
    'Content-Disposition',
    'attachment; filename="planning-simulation.html"',
  )
  exporter(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
  ) {
    return this.exporterSimulation.execute(editionId, id);
  }

  /** Spec planning-import-export-simulation-json (§4) : fichier JSON réimportable. */
  @Get(':editionId/simulation/:id/export-json')
  exporterJson(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const fichier = this.exporterSimulation.executeJson(editionId, id);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="planning-simulation-${fichier.simulationIdOrigine}.json"`,
    );
    return fichier;
  }

  /**
   * Spec planning-import-export-simulation-json (§4) : le fichier devient la
   * simulation courante. Corps non typé : contrôlé par le use case (I1 à I6),
   * le ValidationPipe global ne s'applique pas à un objet libre.
   */
  @Post(':editionId/simulation/importer')
  @HttpCode(200)
  importer(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Body() fichier: unknown,
  ) {
    assertApiWritable();
    return this.importerSimulation.execute(editionId, fichier);
  }

  @Patch(':editionId/simulation/:id/matchs/:num')
  ajuster(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
    @Param('num', ParseIntPipe) num: number,
    @Body() dto: AjusterSimulationDto,
  ) {
    assertApiWritable();
    return this.ajusterSimulation.execute(editionId, id, num, dto);
  }

  /** Spec planning-violations-4 (J6) : déplacer une activité d'une équipe. */
  @Patch(':editionId/simulation/:id/activites/:creneauId/:equipeRef')
  ajusterActivite(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
    @Param('creneauId', ParseIntPipe) creneauId: number,
    @Param('equipeRef') equipeRef: string,
    @Body() dto: AjusterActiviteSimulationDto,
  ) {
    assertApiWritable();
    return this.ajusterActiviteSimulation.execute(
      editionId,
      id,
      creneauId,
      equipeRef,
      dto,
    );
  }

  /** Spec planning-violations-5 (K9) : suggestions calculées à la demande (lecture seule). */
  @Get(':editionId/simulation/:id/violations/:violationId/suggestions')
  suggestions(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
    @Param('violationId') violationId: string,
  ) {
    return this.getSuggestionsCorrection.execute(editionId, id, violationId);
  }

  /** Spec planning-violations-5 (K9) : replacer les activités d'une équipe un jour donné. */
  @Post(':editionId/simulation/:id/equipes/:equipeRef/replacer-activites')
  @HttpCode(200)
  replacerActivites(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
    @Param('equipeRef') equipeRef: string,
    @Query('jour', ParseIntPipe) jour: number,
  ) {
    assertApiWritable();
    return this.replacerActivitesEquipe.execute(editionId, id, equipeRef, jour);
  }

  /** Spec planning-violations-4 (J5, J6) : annuler le dernier ajustement (409 sinon). */
  @Post(':editionId/simulation/:id/annuler-ajustement')
  @HttpCode(200)
  annulerAjustement(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('id') id: string,
  ) {
    assertApiWritable();
    return this.annulerAjustementSimulation.execute(editionId, id);
  }

  @Post(':editionId/confirmer')
  confirmer(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Body() dto: ConfirmerPlanningDto,
  ) {
    assertApiWritable();
    return this.confirmerPlanning.execute(editionId, dto ?? {});
  }

  @Get(':editionId/verification')
  verification(@Param('editionId', ParseIntPipe) editionId: number) {
    return this.getVerificationPlanning.execute(editionId);
  }
}
