import { UnprocessableEntityException } from '@nestjs/common';
import { ControleSaisieService, SaisieBut, SaisiePenalite } from './controle-saisie.service';
import { makeReglesMatch } from '../use-cases/__fixtures__/match-live.fixtures';

const joueur = (id: number, numero: number) => ({ id, nom: `J${numero}`, prenom: 'P', numero, poste: 'AV' });
const EFFECTIFS = {
  equipe1: { equipeId: 10, nom: 'Rennes', joueurs: [joueur(101, 7), joueur(102, 9), joueur(103, 12)], coachs: [] },
  equipe2: { equipeId: 20, nom: 'Nantes', joueurs: [joueur(201, 4)], coachs: [] },
};
const REGLES = makeReglesMatch({ tempsReglementaireSecondes: 1620 });

function makeService(effectifs: unknown = EFFECTIFS) {
  const getEffectifs = { execute: jest.fn().mockResolvedValue(effectifs) };
  return { service: new ControleSaisieService(getEffectifs as any), getEffectifs };
}

async function code(p: Promise<void>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    expect(e).toBeInstanceOf(UnprocessableEntityException);
    return ((e as UnprocessableEntityException).getResponse() as { code: string }).code;
  }
}

const BUT: SaisieBut = { equipeId: 10, buteurId: 101, assist1Id: 102, assist2Id: 103, tempsJeuSecondes: 300 };
const PEN: SaisiePenalite = { equipeId: 20, joueurId: 201, typePenaliteCode: 'mineure', dureeSecondes: 60, tempsJeuDebut: 300 };

describe('ControleSaisieService.verifierBut', () => {
  it('but valide (buteur et 2 passeurs de la feuille) : accepté, feuille lue pour ce match', async () => {
    const { service, getEffectifs } = makeService();
    expect(await code(service.verifierBut(29, BUT, REGLES))).toBeNull();
    expect(getEffectifs.execute).toHaveBeenCalledWith(29);
  });

  it('temps égal au temps réglementaire : accepté ; une seconde de plus : APRES_TEMPS_REGLEMENTAIRE', async () => {
    const { service } = makeService();
    expect(await code(service.verifierBut(29, { ...BUT, tempsJeuSecondes: 1620 }, REGLES))).toBeNull();
    expect(await code(service.verifierBut(29, { ...BUT, tempsJeuSecondes: 1621 }, REGLES))).toBe(
      'APRES_TEMPS_REGLEMENTAIRE',
    );
  });

  it('message explicite avec les temps en mm:ss', async () => {
    const { service } = makeService();
    const e = await service.verifierBut(29, { ...BUT, tempsJeuSecondes: 1625 }, REGLES).catch((x) => x);
    expect(e.getResponse().message).toBe(
      'Événement à 27:05, après la fin du temps réglementaire (27:00).',
    );
  });

  it.each([
    [{ assist1Id: 101 }, 'PASSEUR_EGAL_BUTEUR'],
    [{ assist1Id: null, assist2Id: 101 }, 'PASSEUR_EGAL_BUTEUR'],
    [{ assist1Id: 102, assist2Id: 102 }, 'PASSEURS_IDENTIQUES'],
    [{ buteurId: 999 }, 'JOUEUR_HORS_FEUILLE'],
    [{ assist2Id: 201 }, 'JOUEUR_HORS_FEUILLE'],
    [{ equipeId: 30 }, 'EQUIPE_HORS_MATCH'],
  ])('%p → %s', async (surcharge, attendu) => {
    const { service } = makeService();
    expect(await code(service.verifierBut(29, { ...BUT, ...surcharge }, REGLES))).toBe(attendu);
  });

  it('sans passeur : accepté', async () => {
    const { service } = makeService();
    expect(
      await code(service.verifierBut(29, { equipeId: 10, buteurId: 101, tempsJeuSecondes: 10 }, REGLES)),
    ).toBeNull();
  });

  it('équipe non résolue (equipeId 0 dans les effectifs) : EQUIPE_HORS_MATCH même si equipeId vaut 0', async () => {
    const { service } = makeService({
      equipe1: { ...EFFECTIFS.equipe1, equipeId: 0 },
      equipe2: EFFECTIFS.equipe2,
    });
    expect(await code(service.verifierBut(29, { ...BUT, equipeId: 0 }, REGLES))).toBe('EQUIPE_HORS_MATCH');
  });
});

describe('ControleSaisieService.verifierPenalite', () => {
  it('pénalité valide : acceptée', async () => {
    const { service } = makeService();
    expect(await code(service.verifierPenalite(29, PEN, REGLES))).toBeNull();
  });

  it.each([
    [{ tempsJeuDebut: 1700 }, 'APRES_TEMPS_REGLEMENTAIRE'],
    [{ typePenaliteCode: 'inconnue' }, 'TYPE_PENALITE_INCONNU'],
    [{ dureeSecondes: 45 }, 'DUREE_PENALITE_INVALIDE'],
    [{ dureeSecondes: 0 }, 'DUREE_PENALITE_INVALIDE'],
    [{ dureeSecondes: 1230 }, 'DUREE_PENALITE_INVALIDE'],
    [{ joueurId: 101 }, 'JOUEUR_HORS_FEUILLE'],
    [{ equipeId: 99 }, 'EQUIPE_HORS_MATCH'],
  ])('%p → %s', async (surcharge, attendu) => {
    const { service } = makeService();
    expect(await code(service.verifierPenalite(29, { ...PEN, ...surcharge }, REGLES))).toBe(attendu);
  });

  it.each([30, 90, 1200])('durée %i s : acceptée', async (d) => {
    const { service } = makeService();
    expect(await code(service.verifierPenalite(29, { ...PEN, dureeSecondes: d }, REGLES))).toBeNull();
  });
});
