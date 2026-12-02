import { NotFoundException } from '@nestjs/common';
import { ControleJournalService } from './controle-journal.service';
import { ControleSaisieService } from './controle-saisie.service';
import { MatchBut } from '../../domain/entities/match-but.entity';
import { MatchPenalite } from '../../domain/entities/match-penalite.entity';
import { makeReglesMatch } from '../use-cases/__fixtures__/match-live.fixtures';

// Spec tdm-validation-resultat-et-impact §2.1 (« aucun contrôle bloquant »), track A3.

const joueur = (id: number, numero: number) => ({ id, nom: `J${numero}`, prenom: 'P', numero, poste: 'AV' });
const EFFECTIFS = {
  equipe1: { equipeId: 10, nom: 'Rennes', joueurs: [joueur(101, 7), joueur(102, 9)], coachs: [] },
  equipe2: { equipeId: 20, nom: 'Nantes', joueurs: [joueur(201, 4)], coachs: [] },
};
const REGLES = makeReglesMatch({ tempsReglementaireSecondes: 1620 });
const T = new Date();

const but = (id: number, t: number, o: Partial<{ buteurId: number; assist1Id: number | null }> = {}) =>
  new MatchBut(id, 29, 10, o.buteurId ?? 101, o.assist1Id ?? null, null, t, T);
const pen = (id: number, t: number, joueurId = 201) => new MatchPenalite(id, 29, 20, joueurId, 'mineure', 120, t, T);

function make(buts: MatchBut[], penalites: MatchPenalite[], getEffectifs = { execute: jest.fn().mockResolvedValue(EFFECTIFS) }) {
  const butRepo = { findByNumMatch: jest.fn().mockResolvedValue(buts) };
  const penaliteRepo = { findByNumMatch: jest.fn().mockResolvedValue(penalites) };
  const service = new ControleJournalService(new ControleSaisieService(getEffectifs as any), butRepo as any, penaliteRepo as any);
  return { service, butRepo, penaliteRepo };
}

describe('ControleJournalService.controlerJournal', () => {
  it('journal vide ou correct : aucun blocage', async () => {
    expect(await make([], []).service.controlerJournal(29, REGLES)).toEqual([]);
    expect(await make([but(1, 100, { assist1Id: 102 })], [pen(2, 200)]).service.controlerJournal(29, REGLES)).toEqual([]);
  });

  it('lit le journal du match demandé', async () => {
    const { service, butRepo, penaliteRepo } = make([], []);
    await service.controlerJournal(29, REGLES);
    expect(butRepo.findByNumMatch).toHaveBeenCalledWith(29);
    expect(penaliteRepo.findByNumMatch).toHaveBeenCalledWith(29);
  });

  it('chaque événement fautif donne un blocage avec code, message et cible', async () => {
    const { service } = make([but(5, 300, { assist1Id: 101 })], [pen(6, 400, 999)]);

    const blocages = await service.controlerJournal(29, REGLES);

    expect(blocages).toEqual([
      { code: 'PASSEUR_EGAL_BUTEUR', message: expect.any(String), cible: { type: 'but', id: 5 } },
      { code: 'JOUEUR_HORS_FEUILLE', message: expect.any(String), cible: { type: 'penalite', id: 6 } },
    ]);
  });

  it('ordre déterministe : temps de jeu, puis buts avant pénalités, puis id', async () => {
    const { service } = make(
      [but(9, 1700), but(3, 500, { buteurId: 999 }), but(2, 500, { buteurId: 999 })],
      [pen(1, 500, 999), pen(4, 100, 999)],
    );

    const cibles = (await service.controlerJournal(29, REGLES)).map((b) => `${b.cible.type}:${b.cible.id}`);

    expect(cibles).toEqual(['penalite:4', 'but:2', 'but:3', 'penalite:1', 'but:9']);
  });

  it('but après le temps réglementaire : APRES_TEMPS_REGLEMENTAIRE', async () => {
    const [b] = await make([but(1, 1621)], []).service.controlerJournal(29, REGLES);
    expect(b.code).toBe('APRES_TEMPS_REGLEMENTAIRE');
  });

  it("une erreur qui n'est pas un contrôle (ex. feuille introuvable) remonte telle quelle", async () => {
    const getEffectifs = { execute: jest.fn().mockRejectedValue(new NotFoundException('feuille')) };
    const { service } = make([but(1, 100)], [], getEffectifs);

    await expect(service.controlerJournal(29, REGLES)).rejects.toBeInstanceOf(NotFoundException);
  });
});
