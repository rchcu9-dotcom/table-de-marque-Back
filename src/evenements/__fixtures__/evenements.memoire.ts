import type { LigneEvenement } from '../domain/evenement-match';

export type LigneMemoire = LigneEvenement & {
  envoiStatut: string | null;
  envoyeAt: Date | null;
};

export const T0 = new Date('2027-05-15T08:00:00.000Z');
/** T0 + n secondes. */
export const a = (secondes: number) => new Date(T0.getTime() + secondes * 1000);

export function makeLigne(over: Partial<LigneMemoire> = {}): LigneMemoire {
  return {
    id: 1,
    numMatch: 12,
    type: 'CHRONO_DEMARRE',
    survenuAt: T0,
    precisionHeure: 'DIRECT',
    enregistreAt: T0,
    tempsJeuSecondes: 0,
    score1: 0,
    score2: 0,
    actionJson: null,
    envoiStatut: null,
    envoiTentatives: 0,
    envoiProchaineAt: null,
    envoyeAt: null,
    ...over,
  };
}

const JOUEURS = [
  { id: 101, numero: 9 },
  { id: 102, numero: 11 },
  { id: 103, numero: 17 },
];

const brut = (v: unknown): unknown => (v instanceof Date ? v.getTime() : v);

function correspond(ligne: LigneMemoire, where: Record<string, unknown> = {}) {
  return Object.entries(where).every(([champ, attendu]) => {
    if (attendu === undefined) return true;
    const valeur = brut(ligne[champ as keyof LigneMemoire]);
    if (attendu === null || attendu instanceof Date) {
      return valeur === brut(attendu);
    }
    if (typeof attendu !== 'object') return valeur === attendu;
    const c = attendu as { gt?: number; lte?: Date; in?: unknown[] };
    if (c.gt !== undefined && !((valeur as number) > c.gt)) return false;
    if (c.lte && (valeur === null || (valeur as number) > c.lte.getTime())) {
      return false;
    }
    return !c.in || c.in.includes(valeur);
  });
}

type Ordre = Record<string, 'asc' | 'desc'>;
function trier(lignes: LigneMemoire[], orderBy: Ordre | Ordre[]) {
  const cles = [orderBy].flat().map((o) => Object.keys(o)[0]);
  return lignes.sort((x, y) => {
    for (const cle of cles as (keyof LigneMemoire)[]) {
      const ecart = Number(brut(x[cle])) - Number(brut(y[cle]));
      if (ecart !== 0) return ecart;
    }
    return 0;
  });
}

/** Client Prisma en mémoire, réduit à ce que le module `evenements` utilise. */
export function makePrismaMemoire(initiales: LigneMemoire[] = []) {
  const lignes = initiales.map((l) => ({ ...l }));
  let dernierId = Math.max(0, ...lignes.map((l) => l.id));
  const chercher = (q: {
    where?: Record<string, unknown>;
    orderBy: Ordre | Ordre[];
    take?: number;
  }) =>
    trier(
      lignes.filter((l) => correspond(l, q.where)),
      q.orderBy,
    )
      .slice(0, q.take)
      .map((l) => ({ ...l }));

  const prisma = {
    matchEvenement: {
      create: jest.fn((q: { data: Partial<LigneMemoire> }) => {
        const ligne = makeLigne({ ...q.data, id: ++dernierId });
        lignes.push(ligne);
        return Promise.resolve({ ...ligne });
      }),
      findMany: jest.fn((q: Parameters<typeof chercher>[0]) =>
        Promise.resolve(chercher(q)),
      ),
      findFirst: jest.fn((q: Parameters<typeof chercher>[0]) =>
        Promise.resolve(chercher(q)[0] ?? null),
      ),
      updateMany: jest.fn(
        (q: {
          where: Record<string, unknown>;
          data: Omit<Partial<LigneMemoire>, 'envoiTentatives'> & {
            envoiTentatives?: { increment: number };
          };
        }) => {
          const touchees = lignes.filter((l) => correspond(l, q.where));
          const { envoiTentatives, ...data } = q.data;
          for (const l of touchees) {
            Object.assign(l, data);
            l.envoiTentatives += envoiTentatives?.increment ?? 0;
          }
          return Promise.resolve({ count: touchees.length });
        },
      ),
    },
    inscJoueurDossier: {
      findMany: jest.fn((q: { where: { id: { in: number[] } } }) =>
        Promise.resolve(JOUEURS.filter((j) => q.where.id.in.includes(j.id))),
      ),
    },
  };
  return { prisma, lignes };
}

export const ENV_WEBHOOK = {
  EVENEMENTS_WEBHOOK_URL: 'https://films.example.test/hook',
  EVENEMENTS_WEBHOOK_TOKEN: 'jeton-webhook',
  EVENEMENTS_WEBHOOK_SECRET: 'secret-webhook',
};
const NOMS_ENV = [...Object.keys(ENV_WEBHOOK), 'EVENEMENTS_API_TOKEN'];

/** Pose exactement ces variables EVENEMENTS_* (les autres sont retirées). */
export function poserEnv(env: Record<string, string> = {}): void {
  for (const nom of NOMS_ENV) delete process.env[nom];
  Object.assign(process.env, env);
}
