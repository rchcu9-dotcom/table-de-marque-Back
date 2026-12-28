import { MySqlAtelierRepository } from './mysql-atelier.repository';

// Spec challenge-saisie-j1-ateliers-gardiens §1 : « Arrêt gardien » devient « Gammes chronométrées ».
describe('MySqlAtelierRepository — atelier gardien J1', () => {
  it('libellé « Gammes chronométrées », id et type publics conservés', async () => {
    const atelier = await new MySqlAtelierRepository().findById('atelier-gardien-arret');
    expect(atelier).toMatchObject({
      id: 'atelier-gardien-arret',
      label: 'Gammes chronométrées',
      type: 'gardien_arret',
    });
  });

  it('plus aucun atelier « Arrêt Gardien »', async () => {
    const labels = (await new MySqlAtelierRepository().findAll()).map((a) => a.label);
    expect(labels).not.toContain('Arrêt Gardien');
    expect(labels).toContain('Vitesse Gardien');
  });
});
