import {
  formatParisSqlDateTime,
  parseParisSqlDateTime,
} from './date-paris.utils';

describe('formatParisSqlDateTime', () => {
  it("écrit l'heure murale de Paris en été (UTC+2)", () => {
    expect(formatParisSqlDateTime(new Date('2027-05-29T07:00:00.000Z'))).toBe(
      '2027-05-29 09:00:00',
    );
  });

  it("écrit l'heure murale de Paris en hiver (UTC+1)", () => {
    expect(formatParisSqlDateTime(new Date('2027-01-16T08:00:00.000Z'))).toBe(
      '2027-01-16 09:00:00',
    );
  });

  it('change de jour quand minuit Paris tombe la veille en UTC', () => {
    expect(formatParisSqlDateTime(new Date('2027-05-29T22:30:00.000Z'))).toBe(
      '2027-05-30 00:30:00',
    );
  });

  it('est l’inverse de parseParisSqlDateTime', () => {
    const sql = '2027-05-30 14:27:00';
    expect(formatParisSqlDateTime(parseParisSqlDateTime(sql)!)).toBe(sql);
  });
});
