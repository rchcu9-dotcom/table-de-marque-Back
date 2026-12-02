import { estHorsPlage, jourDe, lendemain, plageEdition } from './plage-edition';

describe('plage-edition (B2)', () => {
  it('lendemain : passage de mois et d’année sans dépendre du fuseau', () => {
    expect(lendemain('2027-05-31')).toBe('2027-06-01');
    expect(lendemain('2026-12-31')).toBe('2027-01-01');
    expect(lendemain('2028-02-28')).toBe('2028-02-29');
  });

  it('lendemain : rejette une date mal formée', () => {
    expect(() => lendemain('31/05/2027')).toThrow('Date de jour invalide');
  });

  it('jourDe : jour UTC d’une date Prisma @db.Date', () => {
    expect(jourDe(new Date('2027-05-14T00:00:00.000Z'))).toBe('2027-05-14');
  });

  it('plageEdition : du premier jour 00:00 au lendemain du dernier (borne exclue), jours non triés', () => {
    expect(plageEdition(['2027-05-16', '2027-05-14', '2027-05-15'])).toEqual({
      debut: '2027-05-14 00:00:00',
      finExclue: '2027-05-17 00:00:00',
    });
  });

  it('plageEdition : null sans jour valide', () => {
    expect(plageEdition([])).toBeNull();
    expect(plageEdition(['pas-une-date'])).toBeNull();
  });

  it('estHorsPlage : bornes inclusive / exclusive', () => {
    const plage = plageEdition(['2027-05-14', '2027-05-16'])!;
    expect(estHorsPlage('2027-05-14 00:00:00', plage)).toBe(false);
    expect(estHorsPlage('2027-05-16 23:59:59', plage)).toBe(false);
    expect(estHorsPlage('2027-05-17 00:00:00', plage)).toBe(true);
    expect(estHorsPlage('2026-05-23 09:00:00', plage)).toBe(true);
  });
});
