import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { Roles } from '@/auth/decorators/roles.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '@/auth/decorators/current-user.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { ValiderResultatDto } from '../application/dto/valider-resultat.dto';
import { RouvrirResultatDto } from '../application/dto/rouvrir-resultat.dto';
import { GetValidationUseCase } from '../application/use-cases/get-validation.usecase';
import { ValiderResultatUseCase } from '../application/use-cases/valider-resultat.usecase';
import { RouvrirResultatUseCase } from '../application/use-cases/rouvrir-resultat.usecase';

/**
 * Validation du résultat et réouverture contrôlée (spec tdm-validation-resultat-et-impact).
 * Routes privées, réservées aux opérateurs (PUBLIC_ROUTES inchangée) ; l'audit
 * (initiales, motif, utilisateur) n'est exposé que sur ces routes.
 */
@Controller('table-de-marque/matches')
export class TableDeMarqueValidationController {
  constructor(
    private readonly getValidation: GetValidationUseCase,
    private readonly validerResultat: ValiderResultatUseCase,
    private readonly rouvrirResultat: RouvrirResultatUseCase,
  ) {}

  @Get(':numMatch/validation')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async validation(@Param('numMatch', ParseIntPipe) numMatch: number) {
    return this.getValidation.execute(numMatch);
  }

  @Post(':numMatch/valider')
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async valider(
    @Param('numMatch', ParseIntPipe) numMatch: number,
    @Body() dto: ValiderResultatDto,
    @CurrentUser() utilisateur: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.validerResultat.execute(numMatch, dto, utilisateur?.id ?? null);
  }

  @Post(':numMatch/rouvrir')
  @HttpCode(200)
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async rouvrir(
    @Param('numMatch', ParseIntPipe) numMatch: number,
    @Body() dto: RouvrirResultatDto,
    @CurrentUser() utilisateur: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.rouvrirResultat.execute(numMatch, dto, utilisateur?.id ?? null);
  }
}
