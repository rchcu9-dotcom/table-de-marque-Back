import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '@/auth/decorators/roles.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '@/auth/decorators/current-user.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { GetEtatSaisonUseCase } from '../../application/use-cases/saison/get-etat-saison.usecase';
import { DemarrerBasculeUseCase } from '../../application/use-cases/saison/demarrer-bascule.usecase';
import { TelechargerDumpBasculeUseCase } from '../../application/use-cases/saison/telecharger-dump-bascule.usecase';
import { PurgerSaisonUseCase } from '../../application/use-cases/saison/purger-saison.usecase';
import { SynchroniserEquipesUseCase } from '../../application/use-cases/saison/synchroniser-equipes.usecase';
import { AbandonnerBasculeUseCase } from '../../application/use-cases/saison/abandonner-bascule.usecase';
import { GetJournalBasculesUseCase } from '../../application/use-cases/saison/get-journal-bascules.usecase';
import { PurgerSaisonDto } from '../../application/dto/saison/purger-saison.dto';

const auteurDe = (user: CurrentUserPayload | undefined) => ({
  utilisateurId: user?.id ?? null,
  auteurEmail: user?.email ?? null,
});

/**
 * Garde-fou de saison et assistant « Préparer la nouvelle saison »
 * (spec planning-confirmation-garde-fou-changement-saison, B3–B12).
 * Organisateur uniquement, aucune route publique.
 */
@Controller('planning')
@Roles('ORGANISATEUR')
export class SaisonTaController {
  constructor(
    private readonly getEtat: GetEtatSaisonUseCase,
    private readonly demarrer: DemarrerBasculeUseCase,
    private readonly telechargerDump: TelechargerDumpBasculeUseCase,
    private readonly purger: PurgerSaisonUseCase,
    private readonly synchroniser: SynchroniserEquipesUseCase,
    private readonly abandonner: AbandonnerBasculeUseCase,
    private readonly getJournal: GetJournalBasculesUseCase,
  ) {}

  @Get(':editionId/saison/etat')
  etat(@Param('editionId', ParseIntPipe) editionId: number) {
    return this.getEtat.execute(editionId);
  }

  @Get(':editionId/saison/bascules')
  journal(@Param('editionId', ParseIntPipe) editionId: number) {
    return this.getJournal.execute(editionId);
  }

  @Post(':editionId/saison/bascules')
  demarrerBascule(
    @Param('editionId', ParseIntPipe) editionId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.demarrer.execute(editionId, auteurDe(user));
  }

  @Get(':editionId/saison/bascules/:basculeId/dump')
  async dump(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('basculeId', ParseIntPipe) basculeId: number,
    @Query('format') format: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const fichier = await this.telechargerDump.execute(
      editionId,
      basculeId,
      format === 'gzip',
    );
    // Le dump contient les noms des joueurs (B16).
    res.set({
      'Content-Type': fichier.contentType,
      'Content-Disposition': `attachment; filename="${fichier.nomFichier}"`,
      'Cache-Control': 'private, no-store',
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return new StreamableFile(fichier.contenu);
  }

  @Post(':editionId/saison/bascules/:basculeId/purge')
  purge(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('basculeId', ParseIntPipe) basculeId: number,
    @Body() _dto: PurgerSaisonDto,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.purger.execute(editionId, basculeId, auteurDe(user));
  }

  @Post(':editionId/saison/bascules/:basculeId/synchroniser-equipes')
  synchroniserEtape(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('basculeId', ParseIntPipe) basculeId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.synchroniser.executerEtape(
      editionId,
      basculeId,
      auteurDe(user),
    );
  }

  @Post(':editionId/saison/bascules/:basculeId/abandonner')
  abandonnerBascule(
    @Param('editionId', ParseIntPipe) editionId: number,
    @Param('basculeId', ParseIntPipe) basculeId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.abandonner.execute(editionId, basculeId, auteurDe(user));
  }

  @Post(':editionId/saison/synchroniser-equipes')
  synchroniserRejouable(
    @Param('editionId', ParseIntPipe) editionId: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.synchroniser.executerRejouable(editionId, auteurDe(user));
  }
}
