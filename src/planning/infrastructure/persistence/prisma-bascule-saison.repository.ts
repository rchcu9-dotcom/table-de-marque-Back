import { Injectable } from '@nestjs/common';
import { Prisma, PlanningBasculeSaison as LigneBascule } from '@prisma/client';
import { PlanningPrismaService } from './planning-prisma.service';
import {
  BasculeSaisonRepository,
  ChampsBascule,
  DumpAStocker,
} from '../../domain/repositories/bascule-saison.repository';
import {
  BasculeSaison,
  StatutBascule,
  VolumesEquipes,
} from '../../domain/saison/bascule-saison.entity';

const EN_COURS: StatutBascule[] = [
  'DUMP_OK',
  'PURGEE',
  'EQUIPES_SYNCHRONISEES',
];

const DATE_ETAPE: Partial<Record<StatutBascule, keyof LigneBascule>> = {
  PURGEE: 'purgeAt',
  EQUIPES_SYNCHRONISEES: 'synchroAt',
  TERMINEE: 'termineeAt',
  ABANDONNEE: 'abandonneeAt',
};

function versEntite(l: LigneBascule): BasculeSaison {
  return new BasculeSaison(
    l.id,
    l.editionId,
    l.editionSortanteId,
    l.statut as StatutBascule,
    l.utilisateurId,
    l.auteurEmail,
    l.dumpId != null
      ? {
          id: l.dumpId,
          nomFichier: l.dumpNomFichier ?? `dump-bascule-${l.id}.json`,
          tailleOctets: l.dumpTailleOctets ?? 0,
          sha256: l.dumpSha256 ?? '',
        }
      : null,
    (l.volumesPurges as Record<string, number> | null) ?? null,
    (l.volumesEquipes as unknown as VolumesEquipes | null) ?? null,
    l.nbSlotsResolus,
    l.nbMatchsCrees,
    l.confirmationId,
    l.dumpAt,
    l.purgeAt,
    l.synchroAt,
    l.termineeAt,
    l.abandonneeAt,
  );
}

function donneesChamps(
  champs: ChampsBascule = {},
): Prisma.PlanningBasculeSaisonUncheckedUpdateInput {
  const { volumesPurges, ...reste } = champs;
  return {
    ...reste,
    ...(volumesPurges !== undefined ? { volumesPurges } : {}),
  };
}

@Injectable()
export class PrismaBasculeSaisonRepository extends BasculeSaisonRepository {
  constructor(private readonly prisma: PlanningPrismaService) {
    super();
  }

  async enCours(): Promise<BasculeSaison | null> {
    const l = await this.prisma.planningBasculeSaison.findFirst({
      where: { statut: { in: EN_COURS } },
      orderBy: { id: 'desc' },
    });
    return l ? versEntite(l) : null;
  }

  async derniereTerminee(): Promise<BasculeSaison | null> {
    const l = await this.prisma.planningBasculeSaison.findFirst({
      where: { statut: 'TERMINEE' },
      orderBy: [{ termineeAt: 'desc' }, { id: 'desc' }],
    });
    return l ? versEntite(l) : null;
  }

  async trouver(id: number): Promise<BasculeSaison | null> {
    const l = await this.prisma.planningBasculeSaison.findUnique({
      where: { id },
    });
    return l ? versEntite(l) : null;
  }

  async creerAvecDump(input: {
    editionId: number;
    editionSortanteId: number | null;
    utilisateurId: number | null;
    auteurEmail: string | null;
    dump: DumpAStocker;
  }): Promise<BasculeSaison> {
    const l = await this.prisma.$transaction(async (tx) => {
      const dump = await tx.planningBasculeDump.create({
        data: {
          contenu: new Uint8Array(input.dump.contenu),
          sha256: input.dump.sha256,
          taille: input.dump.taille,
          compteurs: input.dump.compteurs,
        },
      });
      return tx.planningBasculeSaison.create({
        data: {
          editionId: input.editionId,
          editionSortanteId: input.editionSortanteId,
          statut: 'DUMP_OK',
          utilisateurId: input.utilisateurId,
          auteurEmail: input.auteurEmail,
          dumpId: dump.id,
          dumpNomFichier: input.dump.nomFichier,
          dumpTailleOctets: input.dump.taille,
          dumpSha256: input.dump.sha256,
        },
      });
    });
    return versEntite(l);
  }

  async remplacerDump(
    basculeId: number,
    dump: DumpAStocker,
    auteur: { utilisateurId: number | null; auteurEmail: string | null },
  ): Promise<BasculeSaison> {
    const l = await this.prisma.$transaction(async (tx) => {
      const ancienne = await tx.planningBasculeSaison.findUniqueOrThrow({
        where: { id: basculeId },
      });
      const nouveau = await tx.planningBasculeDump.create({
        data: {
          contenu: new Uint8Array(dump.contenu),
          sha256: dump.sha256,
          taille: dump.taille,
          compteurs: dump.compteurs,
        },
      });
      const maj = await tx.planningBasculeSaison.update({
        where: { id: basculeId },
        data: {
          dumpId: nouveau.id,
          dumpNomFichier: dump.nomFichier,
          dumpTailleOctets: dump.taille,
          dumpSha256: dump.sha256,
          dumpAt: new Date(),
          ...auteur,
        },
      });
      // L'ancien dump est remplacé avant toute purge : il ne protège plus rien.
      if (ancienne.dumpId != null) {
        await tx.planningBasculeDump.delete({ where: { id: ancienne.dumpId } });
      }
      return maj;
    });
    return versEntite(l);
  }

  async lireDump(basculeId: number): Promise<{
    contenu: Buffer;
    sha256: string;
    taille: number;
    nomFichier: string;
  } | null> {
    const l = await this.prisma.planningBasculeSaison.findUnique({
      where: { id: basculeId },
      include: { dump: true },
    });
    if (!l?.dump) return null;
    return {
      contenu: Buffer.from(l.dump.contenu),
      sha256: l.dump.sha256,
      taille: l.dump.taille,
      nomFichier: l.dumpNomFichier ?? `dump-bascule-${l.id}.json`,
    };
  }

  async avancer(
    id: number,
    depuis: StatutBascule[],
    vers: StatutBascule,
    champs?: ChampsBascule,
  ): Promise<BasculeSaison | null> {
    const champDate = DATE_ETAPE[vers];
    const maj = await this.prisma.planningBasculeSaison.updateMany({
      where: { id, statut: { in: depuis } },
      data: {
        statut: vers,
        ...(champDate ? { [champDate]: new Date() } : {}),
        ...donneesChamps(champs),
      } as Prisma.PlanningBasculeSaisonUncheckedUpdateManyInput,
    });
    if (maj.count !== 1) return null;
    return this.trouver(id);
  }

  async majChamps(id: number, champs: ChampsBascule): Promise<void> {
    await this.prisma.planningBasculeSaison.update({
      where: { id },
      data: donneesChamps(champs),
    });
  }

  async journal(editionId: number): Promise<BasculeSaison[]> {
    const lignes = await this.prisma.planningBasculeSaison.findMany({
      where: { editionId },
      orderBy: { id: 'desc' },
    });
    return lignes.map(versEntite);
  }
}
