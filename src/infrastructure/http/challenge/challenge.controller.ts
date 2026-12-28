import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { GetAteliersUseCase } from '@/application/challenge/use-cases/get-ateliers.usecase';
import { GetClassementAtelierUseCase } from '@/application/challenge/use-cases/get-classement-atelier.usecase';
import { GetClassementGlobalUseCase } from '@/application/challenge/use-cases/get-classement-global.usecase';
import { RecordTentativeUseCase } from '@/application/challenge/use-cases/record-tentative.usecase';
import { GetChallengeByEquipeUseCase } from '@/application/challenge/use-cases/get-challenge-by-equipe.usecase';
import { GetChallengeAllUseCase } from '@/application/challenge/use-cases/get-challenge-all.usecase';
import { GetChallengeVitesseFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-vitesse-finales.usecase';
import { GetChallengeGardienFinalesUseCase } from '@/application/challenge/use-cases/get-challenge-gardien-finales.usecase';
import { GetChallengeMitrailletteUseCase } from '@/application/challenge/use-cases/get-challenge-mitraillette.usecase';
import { GetChallengeJ1MomentumUseCase } from '@/application/challenge/use-cases/get-challenge-j1-momentum.usecase';
import { RecordTentativeDto } from '@/application/challenge/dto/record-tentative.dto';
import type { TentativeMetrics } from '@/domain/challenge/entities/tentative-atelier.entity';
import { Public } from '@/auth/decorators/public.decorator';
import { Roles } from '@/auth/decorators/roles.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';

@Controller('challenge')
export class ChallengeController {
  constructor(
    private readonly getAteliers: GetAteliersUseCase,
    private readonly getClassement: GetClassementAtelierUseCase,
    private readonly getClassementGlobal: GetClassementGlobalUseCase,
    private readonly recordTentative: RecordTentativeUseCase,
    private readonly getChallengeByEquipe: GetChallengeByEquipeUseCase,
    private readonly getChallengeAll: GetChallengeAllUseCase,
    private readonly getChallengeVitesseFinales: GetChallengeVitesseFinalesUseCase,
    private readonly getChallengeGardienFinales: GetChallengeGardienFinalesUseCase,
    private readonly getChallengeJ1Momentum: GetChallengeJ1MomentumUseCase,
    private readonly getChallengeMitraillette: GetChallengeMitrailletteUseCase,
  ) {}

  @Get('ateliers')
  @Public()
  async listAteliers() {
    return this.getAteliers.execute();
  }

  @Get('ateliers/:id/classement')
  @Public()
  async classement(@Param('id') id: string) {
    return this.getClassement.execute(id);
  }

  @Get('classement-global')
  @Public()
  async classementGlobal() {
    return this.getClassementGlobal.execute();
  }

  @Post('ateliers/:id/tentatives')
  @Roles('ORGANISATEUR')
  async createTentative(
    @Param('id') id: string,
    @Body() dto: RecordTentativeDto,
  ) {
    assertApiWritable();
    return this.recordTentative.execute({
      atelierId: id,
      joueurId: dto.joueurId,
      metrics: dto.metrics as TentativeMetrics,
    });
  }

  @Get('equipes/:id')
  @Public()
  async challengeByEquipe(@Param('id') id: string) {
    return this.getChallengeByEquipe.execute(id);
  }

  @Get('all')
  @Public()
  async challengeAll(@Query('teamId') teamId?: string) {
    return this.getChallengeAll.execute(teamId);
  }

  @Get('vitesse/j2')
  @Public()
  async challengeVitesseFinales() {
    return this.getChallengeVitesseFinales.execute();
  }

  /** Alias de `vitesse/j2`, conservé pour les clients antérieurs à l'édition 2027. */
  @Get('vitesse/j3')
  @Public()
  async challengeVitesseJ3() {
    return this.getChallengeVitesseFinales.execute();
  }

  @Get('gardien/j2')
  @Public()
  async challengeGardienFinales() {
    return this.getChallengeGardienFinales.execute();
  }

  @Get('gardien/mitraillette')
  @Public()
  async challengeMitraillette() {
    return this.getChallengeMitraillette.execute();
  }

  /** Alias de `gardien/j2`, conservé pour les clients antérieurs à l'édition 2027. */
  @Get('gardien/j3')
  @Public()
  async challengeGardienJ3() {
    return this.getChallengeGardienFinales.execute();
  }

  @Get('j1/momentum')
  @Public()
  async challengeJ1Momentum() {
    return this.getChallengeJ1Momentum.execute();
  }
}
