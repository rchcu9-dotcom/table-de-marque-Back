import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '@/auth/decorators/public.decorator';
import { assertApiWritable } from '@/infrastructure/http/read-only.util';
import { AbonnerDto, EndpointDto } from '../../application/dto/abonnement.dto';
import { AbonnerUseCase } from '../../application/use-cases/abonner.usecase';
import { DesabonnerUseCase } from '../../application/use-cases/desabonner.usecase';
import {
  ConfigurationNotifications,
  GetConfigurationUseCase,
} from '../../application/use-cases/get-configuration.usecase';
import { GetEtatAbonnementUseCase } from '../../application/use-cases/get-etat-abonnement.usecase';
import { limiteRequetes } from '../push.config';

/**
 * Abonnement aux notifications, sans compte. Contrat : doc/features/notifications.md.
 * L'adresse push passe toujours dans le corps, jamais dans l'URL (journaux d'accès).
 */
@Controller('notifications')
@Public()
@UseGuards(ThrottlerGuard)
@Throttle({ default: { ttl: 60_000, limit: () => limiteRequetes() } })
export class NotificationsController {
  constructor(
    private readonly getConfiguration: GetConfigurationUseCase,
    private readonly abonnerAppareil: AbonnerUseCase,
    private readonly getEtat: GetEtatAbonnementUseCase,
    private readonly desabonnerAppareil: DesabonnerUseCase,
  ) {}

  @Get('configuration')
  @Header('Cache-Control', 'no-store')
  async configuration(): Promise<ConfigurationNotifications> {
    return this.getConfiguration.execute();
  }

  @Post('abonnement')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async abonner(@Body() dto: AbonnerDto): Promise<{ equipeId: string }> {
    assertApiWritable();
    return this.abonnerAppareil.execute(dto);
  }

  @Post('abonnement/etat')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async etat(@Body() dto: EndpointDto): Promise<{ equipeId: string | null }> {
    return this.getEtat.execute(dto.endpoint);
  }

  @Post('desabonnement')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async desabonner(@Body() dto: EndpointDto): Promise<void> {
    assertApiWritable();
    await this.desabonnerAppareil.execute(dto.endpoint);
  }
}
