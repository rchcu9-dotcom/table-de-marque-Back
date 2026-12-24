import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '@/auth/decorators/public.decorator';
import { LireEvenementsDto } from '../../application/dto/lire-evenements.dto';
import {
  LireEvenementsUseCase,
  PageEvenements,
} from '../../application/lire-evenements.usecase';
import { JetonEvenementsGuard } from './jeton-evenements.guard';

/** Contrat : doc/features/evenements-match.md. */
@Controller('v1/evenements')
export class EvenementsController {
  constructor(private readonly lireEvenements: LireEvenementsUseCase) {}

  // @Public() ne concerne que le guard global (JWT) : JetonEvenementsGuard protège la route.
  @Get()
  @Public()
  @UseGuards(ThrottlerGuard, JetonEvenementsGuard)
  @Throttle({ default: { ttl: 60_000, limit: 120 } })
  @Header('Cache-Control', 'no-store')
  async lire(@Query() query: LireEvenementsDto): Promise<PageEvenements> {
    return this.lireEvenements.execute(query);
  }
}
