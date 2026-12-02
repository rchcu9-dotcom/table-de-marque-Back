/**
 * Groupe régional du référentiel (spec planning-affectation-equipes-aux-poules §2.3,
 * critère d'équilibrage) : saisie libre, 40 caractères, rognée, vide = null,
 * toujours modifiable même quand le nom court est verrouillé.
 */
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateEquipeReferentielUseCase } from './create-equipe-referentiel.usecase';
import { UpdateEquipeReferentielUseCase } from './update-equipe-referentiel.usecase';
import { UpdateEquipeReferentielDto } from './dto/update-equipe-referentiel.dto';
import { CreateEquipeReferentielDto } from './dto/create-equipe-referentiel.dto';
import {
  GROUPE_REGIONAL_MAX,
  normaliserGroupeRegional,
} from '../../domain/equipe-referentiel-noms';
import { toEquipeReferentielEntity } from '../../infrastructure/persistence/equipe-referentiel.mapper';

type Brut = {
  id: number;
  nom: string;
  nomComplet: string | null;
  logoUrl: string | null;
  groupeRegional: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const brut = (over: Partial<Brut> = {}): Brut => ({
  id: 7,
  nom: 'Meudon',
  nomComplet: null,
  logoUrl: null,
  groupeRegional: null,
  active: true,
  createdAt: new Date('2027-01-01'),
  updatedAt: new Date('2027-01-01'),
  ...over,
});

function prismaUpdate(equipe: Brut, nbInscriptions = 0) {
  let etat = equipe;
  const findUnique = jest
    .fn()
    .mockImplementation((args: { include?: unknown }) =>
      Promise.resolve(
        args.include
          ? { ...etat, _count: { inscriptions: nbInscriptions } }
          : { ...etat },
      ),
    );
  const update = jest
    .fn()
    .mockImplementation(({ data }: { data: Partial<Brut> }) => {
      etat = { ...etat, ...data };
      return Promise.resolve({ ...etat });
    });
  const updateMany = jest
    .fn()
    .mockImplementation(({ data }: { data: Partial<Brut> }) => {
      etat = { ...etat, ...data };
      return Promise.resolve({ count: 1 });
    });
  return {
    prisma: {
      inscEquipeReferentiel: { findUnique, update, updateMany },
    } as any,
    update,
    updateMany,
  };
}

describe('normaliserGroupeRegional', () => {
  it.each([
    ['  Île-de-France  ', 'Île-de-France'],
    ['Île-de-   France', 'Île-de- France'],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
  ])('%p → %p', (entree, attendu) => {
    expect(normaliserGroupeRegional(entree as string | null | undefined)).toBe(
      attendu,
    );
  });

  it(`tronque à ${GROUPE_REGIONAL_MAX} caractères`, () => {
    expect(normaliserGroupeRegional('x'.repeat(60))).toHaveLength(
      GROUPE_REGIONAL_MAX,
    );
  });
});

describe('DTO groupeRegional', () => {
  it('modification : refuse plus de 40 caractères, accepte null', async () => {
    const trop = plainToInstance(UpdateEquipeReferentielDto, {
      groupeRegional: 'x'.repeat(41),
    });
    expect(await validate(trop)).not.toHaveLength(0);
    const nul = plainToInstance(UpdateEquipeReferentielDto, {
      groupeRegional: null,
    });
    expect(await validate(nul)).toHaveLength(0);
  });

  it('création : accepte un groupe régional valide', async () => {
    const dto = plainToInstance(CreateEquipeReferentielDto, {
      nom: 'Meudon',
      groupeRegional: 'Île-de-France',
    });
    expect(await validate(dto)).toHaveLength(0);
  });
});

describe('UpdateEquipeReferentielUseCase — groupeRegional', () => {
  it('enregistre le groupe régional normalisé', async () => {
    const { prisma, update } = prismaUpdate(brut());
    const equipe = await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
      groupeRegional: '  Île-de-France ',
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { nomComplet: null, groupeRegional: 'Île-de-France' },
    });
    expect(equipe.groupeRegional).toBe('Île-de-France');
  });

  it('reste modifiable quand le nom court est verrouillé par des candidatures', async () => {
    const { prisma, update, updateMany } = prismaUpdate(brut(), 3);
    await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
      groupeRegional: 'Bretagne',
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ groupeRegional: 'Bretagne' }),
      }),
    );
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('chaîne vide ou null : efface le groupe régional', async () => {
    for (const valeur of ['', null]) {
      const { prisma, update } = prismaUpdate(
        brut({ groupeRegional: 'Bretagne' }),
      );
      await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
        groupeRegional: valeur,
      });
      expect(update.mock.calls[0][0].data.groupeRegional).toBeNull();
    }
  });

  it('clé absente : le groupe régional n’est pas touché', async () => {
    const { prisma, update } = prismaUpdate(
      brut({ groupeRegional: 'Bretagne' }),
    );
    await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
      nomComplet: 'Meudon HC',
    });
    expect(update.mock.calls[0][0].data).not.toHaveProperty('groupeRegional');
  });

  it('valeur identique : aucune écriture', async () => {
    const { prisma, update, updateMany } = prismaUpdate(
      brut({ groupeRegional: 'Bretagne' }),
    );
    await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
      groupeRegional: ' Bretagne ',
    });
    expect(update).not.toHaveBeenCalled();
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('renommage + groupe régional : une seule écriture conditionnée', async () => {
    const { prisma, updateMany } = prismaUpdate(brut());
    await new UpdateEquipeReferentielUseCase(prisma).execute(7, {
      nom: 'Meudon HC',
      groupeRegional: 'Île-de-France',
    });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany.mock.calls[0][0].data).toMatchObject({
      nom: 'Meudon HC',
      groupeRegional: 'Île-de-France',
    });
  });
});

describe('CreateEquipeReferentielUseCase — groupeRegional', () => {
  it('enregistre le groupe régional normalisé à la création', async () => {
    const create = jest
      .fn()
      .mockResolvedValue(brut({ groupeRegional: 'Bretagne' }));
    const useCase = new CreateEquipeReferentielUseCase({
      inscEquipeReferentiel: { create },
    } as any);
    const equipe = await useCase.execute({
      nom: 'Rennes',
      groupeRegional: ' Bretagne ',
    });
    expect(create.mock.calls[0][0].data.groupeRegional).toBe('Bretagne');
    expect(equipe.groupeRegional).toBe('Bretagne');
  });

  it('sans groupe régional : la colonne n’est pas écrite', async () => {
    const create = jest.fn().mockResolvedValue(brut());
    await new CreateEquipeReferentielUseCase({
      inscEquipeReferentiel: { create },
    } as any).execute({
      nom: 'Rennes',
    });
    expect(create.mock.calls[0][0].data).not.toHaveProperty('groupeRegional');
  });
});

describe('mapper', () => {
  it('expose groupeRegional (null par défaut)', () => {
    expect(
      toEquipeReferentielEntity(brut({ groupeRegional: 'Bretagne' }) as any)
        .groupeRegional,
    ).toBe('Bretagne');
    const { groupeRegional: _ignore, ...sansColonne } = brut();
    expect(
      toEquipeReferentielEntity(sansColonne as any).groupeRegional,
    ).toBeNull();
  });
});
