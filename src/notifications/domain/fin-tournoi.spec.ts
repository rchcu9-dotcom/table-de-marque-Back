import { finNotifications } from './fin-tournoi';

const jours = (...j: string[]) => j.map((d) => new Date(d));

describe('finNotifications', () => {
  it('lendemain du dernier jour à 6 h de Paris, quel que soit l’ordre des jours', () => {
    expect(
      finNotifications(jours('2027-05-24', '2027-05-22', '2027-05-23')),
    ).toEqual(new Date('2027-05-25T04:00:00.000Z'));
  });

  it('heure d’hiver, et passage à l’année suivante', () => {
    expect(finNotifications(jours('2027-12-31'))).toEqual(
      new Date('2028-01-01T05:00:00.000Z'),
    );
  });

  it('nuit du changement d’heure (28 mars 2027) : bien 6 h de Paris', () => {
    expect(finNotifications(jours('2027-03-27'))).toEqual(
      new Date('2027-03-28T04:00:00.000Z'),
    );
  });

  it('aucun jour configuré : null', () => {
    expect(finNotifications([])).toBeNull();
  });
});
