import { formatTempsTa, parseTempsMs } from './temps-ta';

describe('temps-ta (format legacy h:mm:ss:mmm de ta_joueurs)', () => {
  it.each([
    [14_660, '0:00:14:660'],
    [0, '0:00:00:000'],
    [62_500, '0:01:02:500'],
    [3_723_004, '1:02:03:004'],
  ])('formatTempsTa(%i) = %s', (ms, attendu) => {
    expect(formatTempsTa(ms)).toBe(attendu);
  });

  it('arrondit à la milliseconde et borne à 0', () => {
    expect(formatTempsTa(14_660.6)).toBe('0:00:14:661');
    expect(formatTempsTa(-5)).toBe('0:00:00:000');
  });

  it.each([
    ['0:00:14:660', 14_660],
    ['1:02:03:004', 3_723_004],
    ['0:00:00:000', 0],
    ['', 0],
    [null, 0],
    [undefined, 0],
    ['14,66', 0],
    ['0:00:xx:000', 0],
  ])('parseTempsMs(%p) = %i', (s, attendu) => {
    expect(parseTempsMs(s)).toBe(attendu);
  });

  it('aller-retour format → parse', () => {
    for (const ms of [8_000, 14_660, 59_999, 90_000]) {
      expect(parseTempsMs(formatTempsTa(ms))).toBe(ms);
    }
  });
});
