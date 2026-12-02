import {
  BasculeSaison,
  StatutBascule,
  VolumesEquipes,
} from '../../../domain/saison/bascule-saison.entity';

/** Ligne du journal / état d'une bascule de saison (sans le blob du dump). */
export type BasculeSaisonDto = {
  id: number;
  editionId: number;
  editionSortanteId: number | null;
  statut: StatutBascule;
  auteurEmail: string | null;
  dump: { nomFichier: string; tailleOctets: number; sha256: string } | null;
  volumesPurges: Record<string, number> | null;
  volumesEquipes: VolumesEquipes | null;
  nbSlotsResolus: number | null;
  nbMatchsCrees: number | null;
  confirmationId: number | null;
  dumpAt: string;
  purgeAt: string | null;
  synchroAt: string | null;
  termineeAt: string | null;
  abandonneeAt: string | null;
};

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function toBasculeSaisonDto(b: BasculeSaison): BasculeSaisonDto {
  return {
    id: b.id,
    editionId: b.editionId,
    editionSortanteId: b.editionSortanteId,
    statut: b.statut,
    auteurEmail: b.auteurEmail,
    dump: b.dump
      ? {
          nomFichier: b.dump.nomFichier,
          tailleOctets: b.dump.tailleOctets,
          sha256: b.dump.sha256,
        }
      : null,
    volumesPurges: b.volumesPurges,
    volumesEquipes: b.volumesEquipes,
    nbSlotsResolus: b.nbSlotsResolus,
    nbMatchsCrees: b.nbMatchsCrees,
    confirmationId: b.confirmationId,
    dumpAt: b.dumpAt.toISOString(),
    purgeAt: iso(b.purgeAt),
    synchroAt: iso(b.synchroAt),
    termineeAt: iso(b.termineeAt),
    abandonneeAt: iso(b.abandonneeAt),
  };
}
