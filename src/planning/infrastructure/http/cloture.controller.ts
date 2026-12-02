import { Controller, Get, Param, ParseIntPipe, Post } from '@nestjs/common';
import { Roles } from '@/auth/decorators/roles.decorator';
import {
  CurrentUser,
  type CurrentUserPayload,
} from '@/auth/decorators/current-user.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { EtatClotureService } from '../../application/services/etat-cloture.service';
import { PublierPlanningUseCase } from '../../application/use-cases/cloture/publier-planning.usecase';
import { DepublierPlanningUseCase } from '../../application/use-cases/cloture/depublier-planning.usecase';
import { LancerTournoiUseCase } from '../../application/use-cases/cloture/lancer-tournoi.usecase';

const auteurDe = (user: CurrentUserPayload | undefined) => ({
  utilisateurId: user?.id ?? null,
  auteurEmail: user?.email ?? null,
});

/**
 * Check-list « Inscriptions clôturées », publication du planning et lancement
 * du tournoi (spec cloture-2, architecture C1). Préfixe `inscription` : les
 * URL restent celles de l'édition ; le contrôleur vit dans le module planning
 * car il compose les deux domaines (pas de forwardRef). Organisateur uniquement.
 */
@Controller('inscription')
@Roles('ORGANISATEUR')
export class ClotureController {
  constructor(
    private readonly etatCloture: EtatClotureService,
    private readonly publier: PublierPlanningUseCase,
    private readonly depublier: DepublierPlanningUseCase,
    private readonly lancer: LancerTournoiUseCase,
  ) {}

  @Get('editions/:id/cloture')
  etat(@Param('id', ParseIntPipe) id: number) {
    return this.etatCloture.evaluer(id);
  }

  @Post('editions/:id/publier-planning')
  publierPlanning(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.publier.execute(id, auteurDe(user));
  }

  @Post('editions/:id/depublier-planning')
  depublierPlanning(@Param('id', ParseIntPipe) id: number) {
    assertApiWritable();
    return this.depublier.execute(id);
  }

  @Post('editions/:id/demarrer-tournoi')
  demarrer(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: CurrentUserPayload,
  ) {
    assertApiWritable();
    return this.lancer.execute(id, auteurDe(user));
  }
}
