import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
} from '@nestjs/common';
import { Roles } from '@/auth/decorators/roles.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '@/auth/decorators/current-user.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { GetMatchPreparationUseCase } from '../../application/use-cases/get-match-preparation.usecase';
import { MettreAJourPreparationUseCase } from '../../application/use-cases/mettre-a-jour-preparation.usecase';
import { MettreAJourPreparationDto } from '../../application/dto/mettre-a-jour-preparation.dto';

/**
 * Préparation d'un match avant le coup d'envoi (appel des équipes au vestiaire,
 * feuilles, arbitres). Routes privées, réservées aux opérateurs.
 */
@Controller('table-de-marque/matches')
export class TableDeMarquePreparationController {
  constructor(
    private readonly getPreparation: GetMatchPreparationUseCase,
    private readonly mettreAJourPreparation: MettreAJourPreparationUseCase,
  ) {}

  @Get(':numMatch/preparation')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async preparation(@Param('numMatch', ParseIntPipe) numMatch: number) {
    return this.getPreparation.execute(numMatch);
  }

  @Patch(':numMatch/preparation')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async majPreparation(
    @Param('numMatch', ParseIntPipe) numMatch: number,
    @Body() dto: MettreAJourPreparationDto,
    @CurrentUser() utilisateur: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.mettreAJourPreparation.execute(
      numMatch,
      dto,
      utilisateur?.id ?? null,
    );
  }
}
