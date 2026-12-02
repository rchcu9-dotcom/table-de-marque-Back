import { toAgendaView } from './agenda-glace.view';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import { makeMatchLive } from '../use-cases/__fixtures__/match-live.fixtures';
import {
  ligneMatch,
  ligneSurfacage,
} from '../use-cases/__fixtures__/agenda-glace.fixtures';

describe('toAgendaView', () => {
  it('sérialise un match : heure de Paris, équipes connues, PLANIFIE sans ligne live', () => {
    const [item] = toAgendaView([ligneMatch(29, '10:08')], []);

    expect(item).toEqual({
      type: 'match',
      numMatch: 29,
      debut: '2027-05-22T10:08:00+02:00',
      jour: 'J1',
      surface: 'GG',
      competitionType: '5v5',
      pouleCode: 'A',
      pouleName: 'Poule A',
      phase: 'brassage',
      equipe1: { nom: 'Rennes', connue: true },
      equipe2: { nom: 'Nantes', connue: true },
      etat: 'PLANIFIE',
      resultatAcquis: false,
      score1: null,
      score2: null,
    });
  });

  it('sérialise un surfaçage sans exposer de numéro de match', () => {
    const [item] = toAgendaView([ligneSurfacage(1029, '09:48')], []);

    expect(item).toEqual({
      type: 'surfacage',
      numLigne: 1029,
      debut: '2027-05-22T09:48:00+02:00',
      jour: 'J1',
      surface: 'GG',
    });
    expect(item).not.toHaveProperty('numMatch');
  });

  it('place non résolue : connue=false, libellé conservé', () => {
    const [item] = toAgendaView(
      [ligneMatch(31, '11:45', { equipe2Nom: '1er Poule B', equipeId2: null })],
      [],
    );

    expect(item).toMatchObject({
      equipe1: { nom: 'Rennes', connue: true },
      equipe2: { nom: '1er Poule B', connue: false },
    });
  });

  it("l'état et le score live priment sur TA_MATCHS", () => {
    const [item] = toAgendaView(
      [ligneMatch(29, '10:08', { etatTaMatchs: 'x', score1: 9, score2: 9 })],
      [makeMatchLive({ numMatch: 29, etat: MatchLiveEtat.EN_PAUSE, score1Cache: 2, score2Cache: 1 })],
    );

    expect(item).toMatchObject({ etat: 'EN_PAUSE', resultatAcquis: false, score1: 2, score2: 1 });
  });

  it('TERMINE en live : pas encore acquis (résultat à valider, feature 4)', () => {
    const [item] = toAgendaView(
      [ligneMatch(30, '10:35')],
      [makeMatchLive({ numMatch: 30, etat: MatchLiveEtat.TERMINE, score1Cache: 3, score2Cache: 0 })],
    );

    expect(item).toMatchObject({ etat: 'TERMINE', resultatAcquis: false, score1: 3, score2: 0 });
  });

  it('VALIDE en live : acquis', () => {
    const [item] = toAgendaView(
      [ligneMatch(30, '10:35')],
      [makeMatchLive({ numMatch: 30, etat: MatchLiveEtat.VALIDE, score1Cache: 3, score2Cache: 0 })],
    );

    expect(item).toMatchObject({ etat: 'VALIDE', resultatAcquis: true, score1: 3, score2: 0 });
  });

  it("rouvert (TERMINE) alors que TA_MATCHS dit encore 'x' : non acquis", () => {
    const [item] = toAgendaView(
      [ligneMatch(30, '10:35', { etatTaMatchs: 'x', score1: 3, score2: 0 })],
      [makeMatchLive({ numMatch: 30, etat: MatchLiveEtat.TERMINE, score1Cache: 3, score2Cache: 0 })],
    );

    expect(item).toMatchObject({ resultatAcquis: false });
  });

  it('match hérité (ETAT x, sans ligne live) : acquis, score de TA_MATCHS', () => {
    const [item] = toAgendaView(
      [ligneMatch(28, '09:21', { etatTaMatchs: 'x', score1: 3, score2: 1 })],
      [],
    );

    expect(item).toMatchObject({ etat: 'PLANIFIE', resultatAcquis: true, score1: 3, score2: 1 });
  });

  it("ne mélange pas les lignes live d'autres matchs", () => {
    const items = toAgendaView(
      [ligneMatch(29, '10:08'), ligneMatch(30, '10:35')],
      [makeMatchLive({ numMatch: 30, etat: MatchLiveEtat.EN_COURS })],
    );

    expect(items.map((i) => (i.type === 'match' ? i.etat : null))).toEqual(['PLANIFIE', 'EN_COURS']);
  });

  it('trie par heure de début, puis par numéro à heure égale', () => {
    const items = toAgendaView(
      [
        ligneMatch(31, '11:45'),
        ligneSurfacage(1031, '11:02'),
        ligneMatch(120, '10:08', { surface: 'PG', competitionType: '3v3' }),
        ligneMatch(29, '10:08'),
        ligneSurfacage(1029, '09:48'),
      ],
      [],
    );

    expect(items.map((i) => (i.type === 'match' ? i.numMatch : `s${i.numLigne}`))).toEqual([
      's1029',
      29,
      120,
      's1031',
      31,
    ]);
  });

  it('heure d’hiver : décalage +01:00', () => {
    const [item] = toAgendaView(
      [ligneMatch(1, '10:00', { debut: new Date('2027-01-10T09:00:00Z') })],
      [],
    );

    expect(item.debut).toBe('2027-01-10T10:00:00+01:00');
  });
});
