import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Roles } from '@/auth/decorators/roles.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '@/auth/decorators/current-user.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import {
  ATELIERS_SAISIE_CHAMP,
  ATELIERS_SAISIE_GARDIEN,
  type AtelierSaisieChamp,
  type AtelierSaisieGardien,
} from '../../domain/atelier-saisie';
import { EnregistrerResultatChampDto } from '../../application/dto/enregistrer-resultat-champ.dto';
import { MarquerPresenceChampDto } from '../../application/dto/marquer-presence-champ.dto';
import { ParametresChallengeDto } from '../../application/dto/parametres-challenge.dto';
import { EnregistrerResultatChampUseCase } from '../../application/use-cases/enregistrer-resultat-champ.usecase';
import { MarquerPresenceChampUseCase } from '../../application/use-cases/marquer-presence-champ.usecase';
import { AnnulerSaisieUseCase } from '../../application/use-cases/annuler-saisie.usecase';
import { GetFilChallengeUseCase } from '../../application/use-cases/get-fil-challenge.usecase';
import { AppelerEquipeUseCase } from '../../application/use-cases/appeler-equipe.usecase';
import { TerminerPassageUseCase } from '../../application/use-cases/terminer-passage.usecase';
import {
  GetClassementProvisoireUseCase,
  LIMITE_CLASSEMENT_DEFAUT,
} from '../../application/use-cases/get-classement-provisoire.usecase';
import { GetParametresChallengeUseCase } from '../../application/use-cases/get-parametres-challenge.usecase';
import { UpdateParametresChallengeUseCase } from '../../application/use-cases/update-parametres-challenge.usecase';
import {
  DISCIPLINE_VITESSE_GARDIENS,
  TOURS,
  type TourFinale,
} from '@/domain/challenge/services/finales-vitesse';
import { ValiderCourseDto } from '../../application/dto/finales-vitesse.dto';
import { GetFinalesVitesseUseCase } from '../../application/use-cases/get-finales-vitesse.usecase';
import { ValiderCourseFinaleUseCase } from '../../application/use-cases/valider-course-finale.usecase';
import { RouvrirCourseFinaleUseCase } from '../../application/use-cases/rouvrir-course-finale.usecase';
import {
  EnregistrerMitrailletteDto,
  PresenceMitrailletteDto,
} from '../../application/dto/mitraillette.dto';
import { GetMitrailletteUseCase } from '../../application/use-cases/get-mitraillette.usecase';
import { EnregistrerMitrailletteUseCase } from '../../application/use-cases/enregistrer-mitraillette.usecase';
import { MarquerPresenceMitrailletteUseCase } from '../../application/use-cases/marquer-presence-mitraillette.usecase';
import { EnregistrerTempsDto } from '../../application/dto/enregistrer-temps.dto';
import { MarquerPresenceDto } from '../../application/dto/marquer-presence.dto';
import { GetEquipesChallengeUseCase } from '../../application/use-cases/get-equipes-challenge.usecase';
import { GetPassageEquipeUseCase } from '../../application/use-cases/get-passage-equipe.usecase';
import { EnregistrerTempsAtelierUseCase } from '../../application/use-cases/enregistrer-temps-atelier.usecase';
import { MarquerPresenceUseCase } from '../../application/use-cases/marquer-presence.usecase';

/** Enum runtime pour ParseEnumPipe (ateliers saisissables en feature 2). */
const ATELIER_ENUM = Object.fromEntries(
  ATELIERS_SAISIE_GARDIEN.map((a) => [a, a]),
) as Record<AtelierSaisieGardien, AtelierSaisieGardien>;

/** Enum runtime des ateliers de champ (feature 1). */
const ATELIER_CHAMP_ENUM = Object.fromEntries(
  ATELIERS_SAISIE_CHAMP.map((a) => [a, a]),
) as Record<AtelierSaisieChamp, AtelierSaisieChamp>;

/** Enum runtime des tours des finales vitesse (feature 3). */
const TOUR_ENUM = Object.fromEntries(TOURS.map((t) => [t, t])) as Record<
  TourFinale,
  TourFinale
>;

/**
 * Saisie du challenge depuis la table de marque (routes privées, opérateurs).
 * Socle du lot « Saisie du challenge » ; feature 2 : ateliers gardiens J1 ;
 * feature 1 : ateliers joueurs J1, fil des équipes, annulation, pénalités ;
 * feature 3 : finales vitesse joueurs du J2 ;
 * feature 4 : finales vitesse gardiens et mitraillette du J2.
 */
@Controller('challenge-saisie')
export class ChallengeSaisieController {
  constructor(
    private readonly getEquipes: GetEquipesChallengeUseCase,
    private readonly getPassage: GetPassageEquipeUseCase,
    private readonly enregistrerTemps: EnregistrerTempsAtelierUseCase,
    private readonly marquerPresence: MarquerPresenceUseCase,
    private readonly enregistrerChamp: EnregistrerResultatChampUseCase,
    private readonly presenceChamp: MarquerPresenceChampUseCase,
    private readonly annuler: AnnulerSaisieUseCase,
    private readonly getFil: GetFilChallengeUseCase,
    private readonly appeler: AppelerEquipeUseCase,
    private readonly terminer: TerminerPassageUseCase,
    private readonly getClassement: GetClassementProvisoireUseCase,
    private readonly getParametres: GetParametresChallengeUseCase,
    private readonly updateParametres: UpdateParametresChallengeUseCase,
    private readonly getFinales: GetFinalesVitesseUseCase,
    private readonly validerCourse: ValiderCourseFinaleUseCase,
    private readonly rouvrirCourse: RouvrirCourseFinaleUseCase,
    private readonly getMitraillette: GetMitrailletteUseCase,
    private readonly enregistrerMitraillette: EnregistrerMitrailletteUseCase,
    private readonly presenceMitraillette: MarquerPresenceMitrailletteUseCase,
  ) {}

  @Get('equipes')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async equipes() {
    return this.getEquipes.execute();
  }

  @Get('equipes/:taEquipeId/passage')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async passage(@Param('taEquipeId', ParseIntPipe) taEquipeId: number) {
    return this.getPassage.execute(taEquipeId);
  }

  @Put('joueurs/:taJoueurId/ateliers/:atelier')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async temps(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Param('atelier', new ParseEnumPipe(ATELIER_ENUM))
    atelier: AtelierSaisieGardien,
    @Body() dto: EnregistrerTempsDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.enregistrerTemps.execute({
      taJoueurId,
      atelier,
      tempsMs: dto.tempsMs,
      source: dto.source,
      saisiPar: user.id,
    });
  }

  @Put('joueurs/:taJoueurId/presence')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async presence(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Body() dto: MarquerPresenceDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.marquerPresence.execute({
      taJoueurId,
      absent: dto.absent,
      atelier: dto.atelier,
      saisiPar: user.id,
    });
  }

  // ===== Feature 1 : ateliers joueurs J1 =====

  @Get('fil')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async fil() {
    return this.getFil.execute();
  }

  @Post('equipes/:taEquipeId/appeler')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async appelerEquipe(
    @Param('taEquipeId', ParseIntPipe) taEquipeId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.appeler.execute({ taEquipeId, par: user.id });
  }

  @Post('equipes/:taEquipeId/terminer')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async terminerPassage(
    @Param('taEquipeId', ParseIntPipe) taEquipeId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.terminer.execute({ taEquipeId, par: user.id });
  }

  @Put('joueurs/:taJoueurId/champ/:atelier')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async resultatChamp(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Param('atelier', new ParseEnumPipe(ATELIER_CHAMP_ENUM))
    atelier: AtelierSaisieChamp,
    @Body() dto: EnregistrerResultatChampDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.enregistrerChamp.execute({
      taJoueurId,
      atelier,
      tempsMs: dto.tempsMs,
      source: dto.source,
      tirs: dto.tirs,
      portes: dto.portes,
      saisiPar: user.id,
    });
  }

  @Put('joueurs/:taJoueurId/champ/:atelier/presence')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async presenceChampJoueur(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Param('atelier', new ParseEnumPipe(ATELIER_CHAMP_ENUM))
    atelier: AtelierSaisieChamp,
    @Body() dto: MarquerPresenceChampDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.presenceChamp.execute({
      taJoueurId,
      atelier,
      absent: dto.absent,
      saisiPar: user.id,
    });
  }

  @Post('saisies/:saisieId/annuler')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async annulerSaisie(
    @Param('saisieId', ParseIntPipe) saisieId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.annuler.execute({ saisieId, saisiPar: user.id });
  }

  @Get('champ/:atelier/classement')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async classementProvisoire(
    @Param('atelier', new ParseEnumPipe(ATELIER_CHAMP_ENUM))
    atelier: AtelierSaisieChamp,
    @Query('limit') limit?: string,
  ) {
    const n = limit === undefined ? LIMITE_CLASSEMENT_DEFAUT : Number(limit);
    return this.getClassement.execute(atelier, n);
  }

  @Get('editions/:editionId/parametres')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async parametres(@Param('editionId', ParseIntPipe) editionId: number) {
    return this.getParametres.execute(editionId);
  }

  @Put('editions/:editionId/parametres')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async modifierParametres(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Body() dto: ParametresChallengeDto,
  ) {
    assertApiWritable();
    return this.updateParametres.execute(editionId, dto);
  }

  // ===== Feature 3 : finales vitesse joueurs J2 =====

  @Get('finales/vitesse')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async finalesVitesse() {
    return this.getFinales.execute();
  }

  @Put('finales/vitesse/courses/:tour/:numero')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async validerCourseFinale(
    @Param('tour', new ParseEnumPipe(TOUR_ENUM)) tour: TourFinale,
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: ValiderCourseDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.validerCourse.execute({
      tour,
      numero,
      arrivees: dto.arrivees,
      saisiPar: user.id,
    });
  }

  @Post('finales/vitesse/courses/:tour/:numero/rouvrir')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async rouvrirCourseFinale(
    @Param('tour', new ParseEnumPipe(TOUR_ENUM)) tour: TourFinale,
    @Param('numero', ParseIntPipe) numero: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.rouvrirCourse.execute({ tour, numero, saisiPar: user.id });
  }

  // ===== Feature 4 : gardiens J2 (finales vitesse, mitraillette) =====

  @Get('finales/vitesse-gardiens')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async finalesVitesseGardiens() {
    return this.getFinales.execute(DISCIPLINE_VITESSE_GARDIENS);
  }

  @Put('finales/vitesse-gardiens/courses/:tour/:numero')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async validerCourseGardiens(
    @Param('tour', new ParseEnumPipe(TOUR_ENUM)) tour: TourFinale,
    @Param('numero', ParseIntPipe) numero: number,
    @Body() dto: ValiderCourseDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.validerCourse.execute({
      discipline: DISCIPLINE_VITESSE_GARDIENS,
      tour,
      numero,
      arrivees: dto.arrivees,
      saisiPar: user.id,
    });
  }

  @Post('finales/vitesse-gardiens/courses/:tour/:numero/rouvrir')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async rouvrirCourseGardiens(
    @Param('tour', new ParseEnumPipe(TOUR_ENUM)) tour: TourFinale,
    @Param('numero', ParseIntPipe) numero: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.rouvrirCourse.execute({
      discipline: DISCIPLINE_VITESSE_GARDIENS,
      tour,
      numero,
      saisiPar: user.id,
    });
  }

  @Get('mitraillette')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async mitraillette() {
    return this.getMitraillette.execute();
  }

  @Put('mitraillette/gardiens/:taJoueurId/resultat')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async resultatMitraillette(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Body() dto: EnregistrerMitrailletteDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.enregistrerMitraillette.execute({
      taJoueurId,
      buts: dto.buts,
      saisiPar: user.id,
    });
  }

  @Put('mitraillette/gardiens/:taJoueurId/presence')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async presenceGardienMitraillette(
    @Param('taJoueurId', ParseIntPipe) taJoueurId: number,
    @Body() dto: PresenceMitrailletteDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.presenceMitraillette.execute({
      taJoueurId,
      absent: dto.absent,
      saisiPar: user.id,
    });
  }
}
