import {
  debutsAAnnoncer,
  heureEnvoiRepas,
  repasAAnnoncer,
} from './fenetre-repas';

/** Repas à 12 h 00, heure d'été de Paris. */
const DEBUT = new Date('2027-05-22T12:00:00+02:00');
const a = (heure: string) => new Date(`2027-05-22T${heure}+02:00`);

describe('fenêtre d’annonce d’un repas', () => {
  it('envoi prévu 15 minutes avant', () => {
    expect(heureEnvoiRepas(DEBUT)).toEqual(a('11:45:00'));
  });

  it.each([
    ['11:44:59.999', false],
    ['11:45:00', true],
    ['11:50:00', true], // back redémarré (critère 4)
    ['11:54:59.999', true],
    ['11:55:00', false],
    ['11:56:00', false], // critère 4
    ['12:00:00', false],
  ])('à %s : %s', (heure, attendu) => {
    expect(repasAAnnoncer(DEBUT, a(heure))).toBe(attendu);
  });

  it('la présélection en base donne les mêmes bornes', () => {
    for (let s = -1_200; s <= 60; s++) {
      const maintenant = new Date(DEBUT.getTime() + s * 1_000);
      const { apres, jusqua } = debutsAAnnoncer(maintenant);
      expect(DEBUT > apres && DEBUT <= jusqua).toBe(
        repasAAnnoncer(DEBUT, maintenant),
      );
    }
  });
});
