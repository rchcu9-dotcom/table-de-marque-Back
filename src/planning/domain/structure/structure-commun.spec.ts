import { estActiviteRepas } from './structure-commun';

describe('estActiviteRepas', () => {
  it.each(['Repas', 'REPAS du midi', 'Pause repas', 'Rèpas'])(
    '« %s » est un repas',
    (label) => expect(estActiviteRepas(label)).toBe(true),
  );

  it.each(['Challenge', 'Déjeuner', 'Photo', '', null, undefined])(
    '« %s » n’en est pas un',
    (label) => expect(estActiviteRepas(label)).toBe(false),
  );
});
