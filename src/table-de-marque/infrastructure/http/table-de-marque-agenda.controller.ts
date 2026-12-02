import { Controller, Get } from '@nestjs/common';
import { Roles } from '@/auth/decorators/roles.decorator';
import { GetAgendaGlaceUseCase } from '../../application/use-cases/get-agenda-glace.usecase';

/**
 * Agenda de la glace pour l'écran opérateur (fil de la glace, deux modes).
 * Route privée : elle expose l'état live de tous les matchs.
 */
@Controller('table-de-marque/agenda')
export class TableDeMarqueAgendaController {
  constructor(private readonly getAgenda: GetAgendaGlaceUseCase) {}

  @Get()
  @Roles('TABLE_DE_MARQUE', 'ORGANISATEUR')
  async agenda() {
    return this.getAgenda.execute();
  }
}
