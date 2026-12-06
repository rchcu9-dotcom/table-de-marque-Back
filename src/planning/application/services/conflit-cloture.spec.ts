import { ConflictException } from '@nestjs/common';
import { conflitCloture } from './conflit-cloture';

/** Spec cloture-2 C10 : 409 au corps structuré { statusCode, code, message, details }. */
describe('conflitCloture', () => {
  it('produit un 409 au corps structuré, avec les détails', () => {
    const e = conflitCloture('PUBLICATION_IMPOSSIBLE', "À faire d'abord : Planning confirmé.", {
      manquantes: ['PLANNING_CONFIRME'],
      etape: 'CLOTUREE',
    });
    expect(e).toBeInstanceOf(ConflictException);
    expect(e.getStatus()).toBe(409);
    expect(e.getResponse()).toEqual({
      statusCode: 409,
      code: 'PUBLICATION_IMPOSSIBLE',
      message: "À faire d'abord : Planning confirmé.",
      details: { manquantes: ['PLANNING_CONFIRME'], etape: 'CLOTUREE' },
    });
    // Le message reste lisible tel quel par le front (ServerError.message).
    expect(e.message).toBe("À faire d'abord : Planning confirmé.");
  });

  it('détails vides par défaut, sans lienAssistant (contrairement à conflitSaison)', () => {
    const body = conflitCloture('PLANNING_NON_PUBLIE', "Publiez d'abord le planning.").getResponse();
    expect(body).toEqual({
      statusCode: 409,
      code: 'PLANNING_NON_PUBLIE',
      message: "Publiez d'abord le planning.",
      details: {},
    });
    expect(body).not.toHaveProperty('lienAssistant');
  });
});
