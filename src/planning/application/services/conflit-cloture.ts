import { ConflictException } from '@nestjs/common';

/**
 * 409 au corps structuré de la clôture (spec cloture-2, C10) :
 * PUBLICATION_IMPOSSIBLE, DEPUBLICATION_IMPOSSIBLE, PLANNING_NON_PUBLIE,
 * PLANNING_PUBLIE. Pas de lienAssistant (contrairement à conflitSaison).
 */
export function conflitCloture(
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): ConflictException {
  return new ConflictException({ statusCode: 409, code, message, details });
}
