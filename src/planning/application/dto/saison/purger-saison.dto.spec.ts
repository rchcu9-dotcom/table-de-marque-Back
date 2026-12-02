import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PurgerSaisonDto } from './purger-saison.dto';

describe('PurgerSaisonDto (B7)', () => {
  const erreurs = (body: unknown) =>
    validate(plainToInstance(PurgerSaisonDto, body));

  it('accepte exactement « PURGER »', async () => {
    expect(await erreurs({ confirmation: 'PURGER' })).toHaveLength(0);
  });

  it.each([
    {},
    { confirmation: 'purger' },
    { confirmation: 'OUI' },
    { confirmation: 42 },
  ])('refuse %j', async (body) => {
    expect((await erreurs(body)).length).toBeGreaterThan(0);
  });
});
