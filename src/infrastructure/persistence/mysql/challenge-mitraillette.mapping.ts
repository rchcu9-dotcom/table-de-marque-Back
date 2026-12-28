import { estGardien } from '@/domain/challenge/services/atelier-saisi';
import {
  ATELIER_MITRAILLETTE,
  etatDepuisTraces,
  type GardienMitraillette,
} from '@/domain/challenge/services/mitraillette';
import type { PrismaService } from './prisma.service';

/** Lecture commune à la saisie et aux pages publiques : tous les gardiens et leur état. */
export async function lireGardiensMitraillette(
  prisma: PrismaService,
  editionId: number,
): Promise<(GardienMitraillette & { equipeNom: string })[]> {
  const [joueurs, equipes, traces] = await Promise.all([
    prisma.taJoueur.findMany({
      select: {
        id: true,
        equipeId: true,
        numero: true,
        position: true,
        nom: true,
        prenom: true,
        gardienTimeAtelier: true,
      },
    }),
    prisma.taEquipe.findMany({ select: { id: true, equipe: true } }),
    prisma.challengeSaisie.findMany({
      where: { editionId, atelier: ATELIER_MITRAILLETTE },
      select: {
        id: true,
        taJoueurId: true,
        nature: true,
        annuleId: true,
        detailsJson: true,
      },
    }),
  ]);
  const nomEquipe = new Map(equipes.map((e) => [e.id, e.equipe]));
  const etats = etatDepuisTraces(traces);
  return joueurs
    .filter((j) => estGardien({ POSITION: j.position }))
    .map((j) => ({
      taJoueurId: j.id,
      taEquipeId: j.equipeId,
      numero: j.numero,
      prenom: j.prenom,
      nom: j.nom,
      equipeNom: nomEquipe.get(j.equipeId) ?? `Équipe ${j.equipeId}`,
      tempsGammesMs: j.gardienTimeAtelier > 0 ? j.gardienTimeAtelier : null,
      etat: etats.get(j.id) ?? { statut: 'A_PASSER' },
    }));
}
