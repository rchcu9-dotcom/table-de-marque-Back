import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  EffectifsMatchResult,
  GetEffectifsMatchUseCase,
} from '../use-cases/get-effectifs-match.usecase';
import { ReglesMatch, dureePenaliteValide } from './regles-match.service';

/** Contrôles BLOQUANTS (spec §2.5) : la saisie est refusée en 422. Miroir front : controlesSaisie.ts. */
export type CodeBlocage =
  | 'APRES_TEMPS_REGLEMENTAIRE'
  | 'EQUIPE_HORS_MATCH'
  | 'JOUEUR_HORS_FEUILLE'
  | 'PASSEUR_EGAL_BUTEUR'
  | 'PASSEURS_IDENTIQUES'
  | 'DUREE_PENALITE_INVALIDE'
  | 'TYPE_PENALITE_INCONNU';

export type SaisieBut = {
  equipeId: number;
  buteurId: number;
  assist1Id?: number | null;
  assist2Id?: number | null;
  tempsJeuSecondes: number;
};

export type SaisiePenalite = {
  equipeId: number;
  joueurId: number;
  typePenaliteCode: string;
  dureeSecondes: number;
  tempsJeuDebut: number;
};

function bloquer(code: CodeBlocage, message: string): never {
  throw new UnprocessableEntityException({ code, message });
}

function mmss(secondes: number): string {
  const m = Math.floor(secondes / 60);
  const s = secondes % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

@Injectable()
export class ControleSaisieService {
  constructor(private readonly getEffectifs: GetEffectifsMatchUseCase) {}

  async verifierBut(
    numMatch: number,
    but: SaisieBut,
    regles: ReglesMatch,
  ): Promise<void> {
    this.verifierTemps(but.tempsJeuSecondes, regles);
    if (but.assist1Id != null && but.assist1Id === but.buteurId) {
      bloquer('PASSEUR_EGAL_BUTEUR', 'Le passeur ne peut pas être le buteur.');
    }
    if (but.assist2Id != null && but.assist2Id === but.buteurId) {
      bloquer('PASSEUR_EGAL_BUTEUR', 'Le passeur ne peut pas être le buteur.');
    }
    if (but.assist1Id != null && but.assist1Id === but.assist2Id) {
      bloquer(
        'PASSEURS_IDENTIQUES',
        'Les deux passeurs doivent être différents.',
      );
    }
    const joueurs = await this.joueursDeLEquipe(numMatch, but.equipeId);
    for (const [id, role] of [
      [but.buteurId, 'Le buteur'],
      [but.assist1Id, 'Le 1er passeur'],
      [but.assist2Id, 'Le 2e passeur'],
    ] as const) {
      if (id != null && !joueurs.has(id)) {
        bloquer(
          'JOUEUR_HORS_FEUILLE',
          `${role} n'est pas sur la feuille de match de l'équipe.`,
        );
      }
    }
  }

  async verifierPenalite(
    numMatch: number,
    p: SaisiePenalite,
    regles: ReglesMatch,
  ): Promise<void> {
    this.verifierTemps(p.tempsJeuDebut, regles);
    if (!regles.typesPenalite.some((t) => t.code === p.typePenaliteCode)) {
      bloquer(
        'TYPE_PENALITE_INCONNU',
        `Type de pénalité inconnu : ${p.typePenaliteCode}.`,
      );
    }
    if (!dureePenaliteValide(p.dureeSecondes)) {
      bloquer(
        'DUREE_PENALITE_INVALIDE',
        'Durée de pénalité invalide : de 0,5 à 20 min, par pas de 0,5 min.',
      );
    }
    const joueurs = await this.joueursDeLEquipe(numMatch, p.equipeId);
    if (!joueurs.has(p.joueurId)) {
      bloquer(
        'JOUEUR_HORS_FEUILLE',
        "Le joueur pénalisé n'est pas sur la feuille de match de l'équipe.",
      );
    }
  }

  private verifierTemps(temps: number, regles: ReglesMatch): void {
    if (temps > regles.tempsReglementaireSecondes) {
      bloquer(
        'APRES_TEMPS_REGLEMENTAIRE',
        `Événement à ${mmss(temps)}, après la fin du temps réglementaire (${mmss(regles.tempsReglementaireSecondes)}).`,
      );
    }
  }

  private async joueursDeLEquipe(
    numMatch: number,
    equipeId: number,
  ): Promise<Set<number>> {
    const effectifs: EffectifsMatchResult =
      await this.getEffectifs.execute(numMatch);
    const equipe = [effectifs.equipe1, effectifs.equipe2].find(
      (e) => e.equipeId === equipeId && equipeId > 0,
    );
    if (!equipe) {
      bloquer('EQUIPE_HORS_MATCH', 'Cette équipe ne joue pas ce match.');
    }
    return new Set(equipe.joueurs.map((j) => j.id));
  }
}
