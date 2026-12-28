import { ForbiddenException } from '@nestjs/common';

export const API_READ_ONLY_MESSAGE =
  'API en mode lecture seule sur cet environnement';

export function estApiEnLectureSeule(): boolean {
  return (process.env.API_READ_ONLY ?? '').trim().toLowerCase() === 'true';
}

export function assertApiWritable() {
  if (estApiEnLectureSeule()) {
    throw new ForbiddenException(API_READ_ONLY_MESSAGE);
  }
}
