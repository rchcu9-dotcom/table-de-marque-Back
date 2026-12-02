import { GetEquipesCandidatesUseCase } from './get-equipes-candidates.usecase';
import {
  EQUIPES_REF_2027,
  makeGraphe2027,
} from '../../services/__fixtures__/planning.fixtures';

type RefRow = {
  id: number;
  nom: string;
  nomComplet: string | null;
  logoUrl: string | null;
  groupeRegional: string | null;
  active: boolean;
  taEquipes: { id: number }[];
};

function setup(options: {
  inscriptions?: { equipeRefId: number; statut: string }[];
  referentiel?: RefRow[];
  graphe?: ReturnType<typeof makeGraphe2027>;
}) {
  const referentiel = options.referentiel ?? [];
  const repo = {
    getGraphe: jest.fn().mockResolvedValue(options.graphe ?? makeGraphe2027()),
  };
  const prisma = {
    inscInscription: {
      findMany: jest.fn().mockResolvedValue(options.inscriptions ?? []),
    },
    inscEquipeReferentiel: {
      // Simule le OR { active } / { id in } de la vraie requête.
      findMany: jest.fn().mockImplementation(({ where }: any) => {
        const ids: number[] = where.OR[1].id.in;
        return Promise.resolve(
          referentiel.filter((r) => r.active || ids.includes(r.id)),
        );
      }),
    },
  };
  return {
    useCase: new GetEquipesCandidatesUseCase(repo as any, prisma as any),
    repo,
    prisma,
  };
}

const ref = (id: number, nom: string, extra: Partial<RefRow> = {}): RefRow => ({
  id,
  nom,
  nomComplet: null,
  logoUrl: null,
  groupeRegional: null,
  active: true,
  taEquipes: [],
  ...extra,
});

describe('GetEquipesCandidatesUseCase', () => {
  it('critère 2 : une équipe du référentiel non inscrite (Rennes) est proposée, non retenue', async () => {
    const { useCase } = setup({
      referentiel: [ref(4, 'Rennes', { groupeRegional: 'Bretagne' })],
    });
    const [rennes] = await useCase.execute(2);
    expect(rennes).toEqual({
      equipeRefId: 4,
      nom: 'Rennes',
      nomComplet: null,
      logoUrl: null,
      groupeRegional: 'Bretagne',
      statutInscription: null,
      retenue: false,
      taEquipeId: null,
      placeId: null,
    });
  });

  it('placée à la main : retenue et placeId renseigné, même non inscrite', async () => {
    const { useCase } = setup({
      referentiel: [ref(4, 'Rennes')],
      graphe: makeGraphe2027(new Map([[104, 4]])),
    });
    const [rennes] = await useCase.execute(2);
    expect(rennes.retenue).toBe(true);
    expect(rennes.placeId).toBe(104);
  });

  it('retenue selon le statut : liste d’attente et refusée ne le sont pas', async () => {
    const { useCase } = setup({
      inscriptions: [
        { equipeRefId: 1, statut: 'VALIDEE' },
        { equipeRefId: 2, statut: 'LISTE_ATTENTE' },
        { equipeRefId: 3, statut: 'REFUSEE' },
        { equipeRefId: 5, statut: 'CANDIDATE' },
      ],
      referentiel: [
        ref(1, 'Meudon'),
        ref(2, 'Champigny'),
        ref(3, 'Les Volants'),
        ref(5, 'Tours'),
      ],
    });
    const res = await useCase.execute(2);
    const retenue = Object.fromEntries(res.map((c) => [c.nom, c.retenue]));
    expect(retenue).toEqual({
      Meudon: true,
      Champigny: false,
      'Les Volants': false,
      Tours: true,
    });
    expect(res.find((c) => c.nom === 'Champigny')!.statutInscription).toBe(
      'LISTE_ATTENTE',
    );
  });

  it('équipe inscrite mais désactivée dans le référentiel : quand même proposée', async () => {
    const { useCase, prisma } = setup({
      inscriptions: [{ equipeRefId: 9, statut: 'VALIDEE' }],
      referentiel: [
        ref(9, 'La Roche', { active: false }),
        ref(10, 'Inactive', { active: false }),
      ],
    });
    const res = await useCase.execute(2);
    expect(res.map((c) => c.nom)).toEqual(['La Roche']);
    expect(
      prisma.inscEquipeReferentiel.findMany.mock.calls[0][0].where.OR[1].id.in,
    ).toEqual([9]);
  });

  it('expose la fiche ta_equipes liée (taEquipeId)', async () => {
    const { useCase } = setup({
      referentiel: [ref(1, 'Meudon', { taEquipes: [{ id: 33 }] })],
    });
    const [meudon] = await useCase.execute(2);
    expect(meudon.taEquipeId).toBe(33);
  });

  it('tri : retenues d’abord, puis par nom', async () => {
    const { useCase } = setup({
      inscriptions: [{ equipeRefId: 12, statut: 'VALIDEE' }],
      referentiel: [ref(4, 'Rennes'), ref(1, 'Meudon'), ref(12, 'Meyrin')],
    });
    const res = await useCase.execute(2);
    expect(res.map((c) => c.nom)).toEqual(['Meyrin', 'Meudon', 'Rennes']);
  });

  it('réutilise le graphe fourni sans le relire', async () => {
    const { useCase, repo } = setup({
      referentiel: EQUIPES_REF_2027.map((e) => ref(e.id, e.nom)),
    });
    const res = await useCase.execute(2, makeGraphe2027());
    expect(repo.getGraphe).not.toHaveBeenCalled();
    expect(res).toHaveLength(12);
  });
});
