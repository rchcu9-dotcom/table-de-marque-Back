import { Test } from '@nestjs/testing';
import { PrismaService } from '@/infrastructure/persistence/mysql/prisma.service';
import { PlanningPrismaService } from '@/planning/infrastructure/persistence/planning-prisma.service';
import { SurveillanceRepasService } from './application/services/surveillance-repas.service';
import { NotifierAppel } from './domain/notifier-appel';
import { NotifierBut } from './domain/notifier-but';
import { NotificationsModule } from './notifications.module';

it('NotificationsModule : câblage complet, un seul client Prisma', async () => {
  const prisma = {};
  const module = await Test.createTestingModule({
    imports: [NotificationsModule],
  })
    .overrideProvider(PrismaService)
    .useValue(prisma)
    .compile();
  for (const type of [NotifierAppel, NotifierBut, SurveillanceRepasService]) {
    expect(module.get(type)).toBeDefined();
  }
  // Un second PrismaClient ouvrirait un second pool de connexions.
  expect(module.get(PlanningPrismaService)).toBe(prisma);
});
