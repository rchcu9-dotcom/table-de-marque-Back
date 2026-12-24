import { toEditionEntity, type InscEditionAvecAnneesAge } from './edition.mapper';

// Spec ajouter-dans-mails-paiement-attendu-note-merci-de-confirmer- (P2) : le champ
// msgPaiementAttenduNote est mappé à sa place, sans décaler les champs voisins.
function makeRaw(overrides: Record<string, unknown> = {}): InscEditionAvecAnneesAge {
  return {
    id: 2,
    nom: 'RCHC U11 2027',
    categorie: 'U11',
    annee: 2027,
    etape: 'INSCRIPTIONS_OUVERTES',
    dateDebut: new Date('2027-05-22'),
    dateFinDebut: new Date('2027-03-01'),
    fraisInscription: 300,
    prixRepas: 12,
    nbPlacesMax: 12,
    imageUrl: null,
    imageDossierUrl: null,
    imageRibUrl: null,
    imageRibData: null,
    imageRibUpdatedAt: null,
    contactEmail: null,
    contactPhone: null,
    dureeSurfacageMin: 20,
    dureeMatchPouleMin: 27,
    dureeMatchFinalMin: 33,
    affichagePlanningPublic: false,
    msgBienvenue: null,
    msgFaisonsConnaissance: null,
    msgSelectionEquipe: null,
    msgAjoutEquipe: null,
    msgInscriptionEnCours: null,
    msgInscriptionValidee: null,
    msgLancerDemande: null,
    msgDemandeSoumise: null,
    msgEquipeRefusee: null,
    msgListeAttente: null,
    msgPaiementAttendu: 'Paiement',
    msgChequeInfo1: 'Chèque 1',
    msgChequeInfo2: 'Chèque 2',
    msgPaiementAttenduNote: 'NOTE : vite.\n\nNOTE 2 : {{nbEquipes}} équipes.',
    msgInscriptionConfirmee: 'Confirmée',
    msgRenseigneJoueurs: 'Joueurs',
    anneesAge: [{ annee: 2017 }, { annee: 2016 }],
    createdAt: new Date('2026-10-01'),
    updatedAt: new Date('2026-12-13'),
    ...overrides,
  } as unknown as InscEditionAvecAnneesAge;
}

describe('toEditionEntity — msgPaiementAttenduNote', () => {
  it('mappe la note telle quelle (jetons non interpolés côté back)', () => {
    const edition = toEditionEntity(makeRaw());
    expect(edition.msgPaiementAttenduNote).toBe(
      'NOTE : vite.\n\nNOTE 2 : {{nbEquipes}} équipes.',
    );
  });

  it('ne décale pas les champs voisins (constructeur positionnel)', () => {
    const edition = toEditionEntity(makeRaw());
    expect(edition.msgChequeInfo2).toBe('Chèque 2');
    expect(edition.msgInscriptionConfirmee).toBe('Confirmée');
    expect(edition.msgRenseigneJoueurs).toBe('Joueurs');
    expect(edition.anneesAge).toEqual([2016, 2017]);
    expect(edition.updatedAt).toEqual(new Date('2026-12-13'));
  });

  it.each([
    ['null', null],
    ['absent (colonne non encore lue)', undefined],
  ])('donne null quand la note est %s', (_label, valeur) => {
    expect(
      toEditionEntity(makeRaw({ msgPaiementAttenduNote: valeur })).msgPaiementAttenduNote,
    ).toBeNull();
  });
});
