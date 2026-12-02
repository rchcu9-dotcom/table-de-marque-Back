import { VerificationInput } from '../verification-planning.service';
import {
  makeActiviteGeneree,
  makeEquipe,
  makeJour,
  makeMatchGenere,
} from './planning.fixtures';

/**
 * Fixture partagée des violations du planning (specs planning-violations-2 et 3).
 *
 * Les 4 violations réelles du 2026-11-30 :
 *   ref:1  : délai 2→match = 31 min (min 60)   ref:20 : chevauchement match/2 (4 min)
 *   ref:10 : chevauchement match/1 (13 min)     ref:11 : délai 1→match = 13 min (min 45)
 * Heures écrites en heure de Paris (mai, UTC+2) via `paris()`.
 */

export const REPAS = 1;
export const CHALLENGE = 2;

export const paris = (hhmm: string, jour = '2026-05-23') => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(
    Date.UTC(
      Number(jour.slice(0, 4)),
      Number(jour.slice(5, 7)) - 1,
      Number(jour.slice(8, 10)),
      h - 2,
      m,
    ),
  );
};

export const EQUIPES = [
  makeEquipe({ ref: 'ref:1', nom: 'Meudon', equipeId: null }),
  makeEquipe({ ref: 'ref:20', nom: 'Évry', equipeId: null }),
  makeEquipe({ ref: 'ref:10', nom: 'Neuilly', equipeId: null }),
  makeEquipe({ ref: 'ref:11', nom: 'Lyon', equipeId: null }),
  makeEquipe({ ref: 'ref:31', nom: 'Cergy', equipeId: null }),
  makeEquipe({ ref: 'ref:32', nom: 'Tours', equipeId: null }),
  makeEquipe({ ref: 'ref:33', nom: 'Dijon', equipeId: null }),
  makeEquipe({ ref: 'ref:34', nom: 'Brest', equipeId: null }),
];

export const J1 = makeJour({
  numeroJour: 1,
  date: new Date('2026-05-23T00:00:00.000Z'),
  heureDebut: paris('08:00'),
  heureFin: paris('22:00'),
});
export const J2 = makeJour({
  id: 2,
  numeroJour: 2,
  date: new Date('2026-05-24T00:00:00.000Z'),
  heureDebut: paris('08:00', '2026-05-24'),
  heureFin: paris('22:00', '2026-05-24'),
});

export const m = (
  numMatch: number,
  e1: string,
  e2: string,
  debut: Date,
  dureeMin = 27,
  extra = {},
) =>
  makeMatchGenere({
    numMatch,
    jour: 1,
    equipe1Ref: e1,
    equipe1Nom: EQUIPES.find((e) => e.ref === e1)?.nom ?? e1,
    equipe2Ref: e2,
    equipe2Nom: EQUIPES.find((e) => e.ref === e2)?.nom ?? e2,
    dateHeure: debut,
    dureeMin,
    ...extra,
  });

export const act = (
  creneauId: number,
  ref: string,
  activiteId: number,
  label: string,
  debut: Date,
  fin: Date,
) =>
  makeActiviteGeneree({
    creneauId,
    equipeRef: ref,
    equipeNom: EQUIPES.find((e) => e.ref === ref)?.nom ?? ref,
    activiteId,
    activiteLabel: label,
    debut,
    fin,
  });

/** Les 4 situations de l'exemple de la spec, chacune avec un adversaire « témoin ». */
export function exempleSpec(): VerificationInput {
  return {
    matches: [
      m(5, 'ref:10', 'ref:34', paris('09:00'), 40), // Neuilly
      m(9, 'ref:20', 'ref:33', paris('10:00'), 40), // Évry
      m(14, 'ref:11', 'ref:31', paris('12:00')), // Lyon
      m(20, 'ref:1', 'ref:32', paris('14:00')), // Meudon
    ],
    activites: [
      act(1, 'ref:10', REPAS, 'Repas', paris('09:27'), paris('10:07')),
      act(2, 'ref:20', CHALLENGE, 'Challenge', paris('10:36'), paris('11:06')),
      act(3, 'ref:11', REPAS, 'Repas', paris('11:15'), paris('11:47')),
      act(4, 'ref:1', CHALLENGE, 'Challenge', paris('13:00'), paris('13:29')),
    ],
    jours: [J1, J2],
    delaiMinActivite: {
      [String(REPAS)]: { match: 45 },
      [String(CHALLENGE)]: { match: 60 },
    },
    nbPatinoires: 3,
    equipes: EQUIPES,
  };
}

export const MESSAGES_EXEMPLE = [
  'Neuilly — J1 : match n°5 contre Brest (09:00–09:40) chevauche Repas (09:27–10:07) de 13 min',
  'Évry — J1 : match n°9 contre Dijon (10:00–10:40) chevauche Challenge (10:36–11:06) de 4 min',
  "Lyon — J1 : Repas (11:15–11:47) puis match n°14 contre Cergy (12:00) : 13 min d'écart, 45 min exigées (il manque 32 min)",
  "Meudon — J1 : Challenge (13:00–13:29) puis match n°20 contre Tours (14:00) : 31 min d'écart, 60 min exigées (il manque 29 min)",
];
