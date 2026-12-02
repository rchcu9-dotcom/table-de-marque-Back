import {
  CLES_CLOTURE,
  CLES_PREREQUIS_PUBLICATION,
  EntreeCloture,
  LIBELLES_CLOTURE,
  compterCandidatures,
  evaluerCloture,
  parametresSportifsRemplis,
  statutBasculeEdition,
} from './evaluer-cloture';

/** Édition CLOTUREE dont toute la check-list est faite, non publiée. */
function entree(overrides: Partial<EntreeCloture> = {}): EntreeCloture {
  return {
    etape: 'CLOTUREE',
    affichagePlanningPublic: false,
    candidatures: { retenues: 12, nbPlacesMax: 12, dossiersComplets: 12, paiementsAttendus: 0 },
    parametresSportifsRemplis: true,
    affectationPhase1: { avecGraphe: true, places: 12, fictives: 0 },
    bascule: { statut: 'TERMINEE', synchroAt: new Date('2027-04-01T10:00:00.000Z') },
    site: { nbEquipes: 12, nbJoueurs: 180 },
    confirmation: {
      confirmedAt: new Date('2027-04-02T09:30:00.000Z'),
      nbMatchsCrees: 66,
      forcageEquipesFictives: false,
    },
    plage: { du: '2027-05-15', au: '2027-05-17' },
    ...overrides,
  };
}

const ligne = (etat: ReturnType<typeof evaluerCloture>, cle: string) =>
  etat.lignes.find((l) => l.cle === cle)!;

describe('evaluerCloture', () => {
  it('rend toujours les 6 lignes, dans l’ordre de la spec (CA2)', () => {
    const etat = evaluerCloture(entree({ bascule: { statut: null, synchroAt: null }, confirmation: null }));
    expect(etat.lignes.map((l) => l.cle)).toEqual([...CLES_CLOTURE]);
    expect(CLES_CLOTURE).toEqual([
      'EQUIPES_INSCRITES',
      'FORMULE_POULES',
      'SAISON_ARCHIVEE',
      'EQUIPES_JOUEURS_SITE',
      'PLANNING_CONFIRME',
      'PLANNING_PUBLIE',
    ]);
  });

  it('tout fait, non publié : publiable, aucune manquante, aucun motif', () => {
    const etat = evaluerCloture(entree());
    expect(etat.publiable).toBe(true);
    expect(etat.manquantes).toEqual([]);
    expect(etat.lignes.slice(0, 5).every((l) => l.fait)).toBe(true);
    expect(ligne(etat, 'PLANNING_PUBLIE')).toMatchObject({ fait: false, motifBlocage: null });
  });

  describe('ligne 1 — équipes inscrites (informative)', () => {
    it('reste faite et sans avertissement quand tout est complet', () => {
      const l = ligne(evaluerCloture(entree()), 'EQUIPES_INSCRITES');
      expect(l).toMatchObject({
        fait: true,
        avertissement: false,
        details: { retenues: 12, nbPlacesMax: 12, dossiersComplets: 12, paiementsAttendus: 0 },
      });
    });

    it.each([
      ['dossiers incomplets', { retenues: 12, nbPlacesMax: 12, dossiersComplets: 10, paiementsAttendus: 0 }],
      ['paiements en attente', { retenues: 12, nbPlacesMax: 12, dossiersComplets: 12, paiementsAttendus: 2 }],
    ])('avertit sans bloquer : %s', (_cas, candidatures) => {
      const etat = evaluerCloture(entree({ candidatures }));
      expect(ligne(etat, 'EQUIPES_INSCRITES')).toMatchObject({ fait: true, avertissement: true });
      expect(etat.publiable).toBe(true);
    });
  });

  describe('ligne 2 — formule sportive et poules', () => {
    it('non faite si les paramètres sportifs ne sont pas remplis', () => {
      const etat = evaluerCloture(entree({ parametresSportifsRemplis: false }));
      expect(ligne(etat, 'FORMULE_POULES').fait).toBe(false);
      expect(etat.manquantes).toEqual(['FORMULE_POULES']);
    });

    it('non faite si une place de phase 1 est tenue par une équipe fictive', () => {
      const etat = evaluerCloture(
        entree({ affectationPhase1: { avecGraphe: true, places: 12, fictives: 2 } }),
      );
      expect(ligne(etat, 'FORMULE_POULES')).toMatchObject({
        fait: false,
        details: { places: 12, affectees: 10, fictives: 2 },
      });
    });

    it('non faite avec un graphe sans aucune place', () => {
      const etat = evaluerCloture(
        entree({ affectationPhase1: { avecGraphe: true, places: 0, fictives: 0 } }),
      );
      expect(ligne(etat, 'FORMULE_POULES').fait).toBe(false);
    });

    it('moteur legacy (sans graphe) : faite sans fictive, même sans place', () => {
      const etat = evaluerCloture(
        entree({ affectationPhase1: { avecGraphe: false, places: 0, fictives: 0 } }),
      );
      expect(ligne(etat, 'FORMULE_POULES').fait).toBe(true);
    });
  });

  describe('lignes 3 à 5 — statut de la bascule de l’édition', () => {
    it.each([
      [null, false, false, false],
      ['DUMP_OK', false, false, false],
      ['PURGEE', true, false, false],
      ['EQUIPES_SYNCHRONISEES', true, true, false],
      ['TERMINEE', true, true, true],
    ] as const)('statut %s : archivée=%s, synchronisée=%s, confirmée=%s', (statut, l3, l4, l5) => {
      const etat = evaluerCloture(entree({ bascule: { statut, synchroAt: null } }));
      expect(ligne(etat, 'SAISON_ARCHIVEE').fait).toBe(l3);
      expect(ligne(etat, 'EQUIPES_JOUEURS_SITE').fait).toBe(l4);
      expect(ligne(etat, 'PLANNING_CONFIRME').fait).toBe(l5);
    });

    it('une bascule ABANDONNEE ne compte pour aucune ligne', () => {
      const etat = evaluerCloture(entree({ bascule: { statut: 'ABANDONNEE', synchroAt: null } }));
      expect(etat.manquantes).toEqual(['SAISON_ARCHIVEE', 'EQUIPES_JOUEURS_SITE', 'PLANNING_CONFIRME']);
    });

    it('ligne 4 : comptes du site et date de synchronisation en ISO', () => {
      const l = ligne(evaluerCloture(entree()), 'EQUIPES_JOUEURS_SITE');
      expect(l.details).toEqual({
        nbEquipes: 12,
        nbJoueurs: 180,
        synchroLe: '2027-04-01T10:00:00.000Z',
      });
    });

    it('ligne 5 : matchs, date de confirmation et plage de l’édition', () => {
      const l = ligne(evaluerCloture(entree()), 'PLANNING_CONFIRME');
      expect(l).toMatchObject({
        avertissement: false,
        details: {
          nbMatchs: 66,
          confirmeLe: '2027-04-02T09:30:00.000Z',
          forcageEquipesFictives: false,
          du: '2027-05-15',
          au: '2027-05-17',
        },
      });
    });

    it('ligne 5 : avertissement si la confirmation a été forcée avec des équipes fictives', () => {
      const etat = evaluerCloture(
        entree({
          confirmation: {
            confirmedAt: new Date('2027-04-02T09:30:00.000Z'),
            nbMatchsCrees: 66,
            forcageEquipesFictives: true,
          },
        }),
      );
      expect(ligne(etat, 'PLANNING_CONFIRME')).toMatchObject({ fait: true, avertissement: true });
      expect(etat.publiable).toBe(true);
    });

    it('ligne 5 : détails nuls sans confirmation ni jours', () => {
      const l = ligne(evaluerCloture(entree({ confirmation: null, plage: null })), 'PLANNING_CONFIRME');
      expect(l.details).toEqual({
        nbMatchs: null,
        confirmeLe: null,
        forcageEquipesFictives: false,
        du: null,
        au: null,
      });
    });
  });

  describe('ligne 6 — publication (CA3)', () => {
    it('motif listant les lignes manquantes, dans l’ordre', () => {
      const etat = evaluerCloture(
        entree({ parametresSportifsRemplis: false, bascule: { statut: 'PURGEE', synchroAt: null } }),
      );
      expect(etat.publiable).toBe(false);
      expect(etat.manquantes).toEqual(['FORMULE_POULES', 'EQUIPES_JOUEURS_SITE', 'PLANNING_CONFIRME']);
      expect(ligne(etat, 'PLANNING_PUBLIE').motifBlocage).toBe(
        "À faire d'abord : Formule sportive et poules, Équipes et joueurs du site, Planning confirmé.",
      );
    });

    it.each(['CREEE', 'INSCRIPTIONS_OUVERTES', 'TOURNOI_DEMARRE'])(
      "jamais publiable hors CLOTUREE (%s), motif « inscriptions non clôturées »",
      (etape) => {
        const etat = evaluerCloture(entree({ etape }));
        expect(etat.publiable).toBe(false);
        expect(ligne(etat, 'PLANNING_PUBLIE').motifBlocage).toBe(
          'Les inscriptions ne sont pas clôturées.',
        );
      },
    );

    it('publié : ligne faite, sans motif, même si un prérequis manque', () => {
      const etat = evaluerCloture(
        entree({ affichagePlanningPublic: true, parametresSportifsRemplis: false }),
      );
      expect(ligne(etat, 'PLANNING_PUBLIE')).toMatchObject({ fait: true, motifBlocage: null });
    });

    it('les prérequis sont exactement les lignes 2 à 5', () => {
      expect(CLES_PREREQUIS_PUBLICATION).toEqual(CLES_CLOTURE.slice(1, 5));
      for (const cle of CLES_CLOTURE) expect(LIBELLES_CLOTURE[cle]).toBeTruthy();
    });
  });
});

describe('statutBasculeEdition', () => {
  it('null sans bascule', () => {
    expect(statutBasculeEdition([])).toBeNull();
  });

  it('rang le plus avancé, une bascule abandonnée puis une nouvelle', () => {
    expect(
      statutBasculeEdition([{ statut: 'ABANDONNEE' }, { statut: 'PURGEE' }, { statut: 'DUMP_OK' }]),
    ).toBe('PURGEE');
  });

  it('seulement des bascules abandonnées : null', () => {
    expect(statutBasculeEdition([{ statut: 'ABANDONNEE' }])).toBeNull();
  });

  it('TERMINEE l’emporte', () => {
    expect(statutBasculeEdition([{ statut: 'TERMINEE' }, { statut: 'EQUIPES_SYNCHRONISEES' }])).toBe(
      'TERMINEE',
    );
  });
});

describe('compterCandidatures', () => {
  it('retenues = VALIDEE, DOSSIER_EN_COURS, DOSSIER_COMPLET ; paiements = PAIEMENT_ATTENDU', () => {
    expect(
      compterCandidatures(
        ['VALIDEE', 'DOSSIER_EN_COURS', 'DOSSIER_COMPLET', 'DOSSIER_COMPLET', 'PAIEMENT_ATTENDU', 'REFUSEE', 'LISTE_ATTENTE'],
        16,
      ),
    ).toEqual({ retenues: 4, nbPlacesMax: 16, dossiersComplets: 2, paiementsAttendus: 1 });
  });

  it('aucune candidature', () => {
    expect(compterCandidatures([], 12)).toEqual({
      retenues: 0,
      nbPlacesMax: 12,
      dossiersComplets: 0,
      paiementsAttendus: 0,
    });
  });
});

describe('parametresSportifsRemplis', () => {
  it('vrai quand patinoires, poules et équipes par poule sont renseignés', () => {
    expect(parametresSportifsRemplis({ nbPatinoires: 1, nbPoules: 3, nbEquipesParPoule: 4 })).toBe(true);
  });

  it.each([
    [{ nbPatinoires: null, nbPoules: 3, nbEquipesParPoule: 4 }],
    [{ nbPatinoires: 1, nbPoules: null, nbEquipesParPoule: 4 }],
    [{ nbPatinoires: 1, nbPoules: 3, nbEquipesParPoule: null }],
  ])('faux si un champ manque : %o', (p) => {
    expect(parametresSportifsRemplis(p)).toBe(false);
  });
});
