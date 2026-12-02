import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CreneauActiviteRepository,
  CRENEAU_ACTIVITE_REPOSITORY,
} from '../../../domain/repositories/creneau-activite.repository';
import {
  ActiviteCatalogueRepository,
  ACTIVITE_CATALOGUE_REPOSITORY,
} from '../../../domain/repositories/activite-catalogue.repository';
import {
  InscriptionEditionJourRepository,
  INSCRIPTION_EDITION_JOUR_REPOSITORY,
} from '../../../domain/repositories/inscription-edition-jour.repository';
import { CreneauActivite } from '../../../domain/entities/creneau-activite.entity';
import { CreneauActiviteStatut } from '../../../domain/enums/creneau-activite-statut.enum';
import {
  analyserGrille,
  calculerGrille,
  CreneauGrille,
  GrilleInvalideError,
  ParametresGrille,
} from '../../../domain/services/grille-creneaux';
import { jourDe } from '../../../domain/saison/plage-edition';
import { GenererGrilleCreneauxDto } from '../../dto/generer-grille-creneaux.dto';
import { GetParametresSportifsUseCase } from '../get-parametres-sportifs.usecase';
import { EditionVerrouService } from '@/inscription/application/shared/edition-verrou.service';

export type ApercuGrille = {
  activiteId: number;
  jourId: number;
  /** YYYY-MM-DD */
  date: string;
  parametres: {
    capacite: number;
    decalageMin: number;
    dureeMin: number;
    plages: { debut: string; nbCreneaux: number }[];
  };
  creneaux: {
    index: number;
    plage: number;
    groupe: number;
    place: number;
    debut: string;
    fin: string;
    horsJournee: boolean;
    chevauche: number[];
  }[];
  nbHorsJournee: number;
  nbChevauchements: number;
  /** LIBRE de l'activité ce jour-là qui seront supprimés (0 sans remplacerLibres). */
  nbLibresRemplaces: number;
  /** CONFIRME de l'activité ce jour-là, jamais touchés. */
  nbConfirmesConserves: number;
};

export type ResultatGrille = ApercuGrille & {
  supprimes: number;
  crees: CreneauActivite[];
};

type Preparation = {
  apercu: ApercuGrille;
  grille: CreneauGrille[];
  date: Date;
  remplacer: boolean;
};

/**
 * Génération d'une grille de créneaux d'activité (spec planning-generation-
 * grille-creneaux-activite, architecture G1–G8). L'aperçu et l'écriture
 * partagent `preparer` : ce qui est écrit est exactement ce qui a été prévisualisé.
 */
@Injectable()
export class GenererGrilleCreneauxUseCase {
  constructor(
    @Inject(CRENEAU_ACTIVITE_REPOSITORY)
    private readonly creneaux: CreneauActiviteRepository,
    @Inject(ACTIVITE_CATALOGUE_REPOSITORY)
    private readonly activites: ActiviteCatalogueRepository,
    @Inject(INSCRIPTION_EDITION_JOUR_REPOSITORY)
    private readonly jours: InscriptionEditionJourRepository,
    private readonly getParametresSportifs: GetParametresSportifsUseCase,
    private readonly editionVerrou: EditionVerrouService,
  ) {}

  /** Lecture seule : aucun verrou (G7). */
  async apercu(
    editionId: number,
    dto: GenererGrilleCreneauxDto,
  ): Promise<ApercuGrille> {
    return (await this.preparer(editionId, dto)).apercu;
  }

  async executer(
    editionId: number,
    dto: GenererGrilleCreneauxDto,
  ): Promise<ResultatGrille> {
    // Formule sportive figée au lancement du tournoi → 409 (critère 4).
    await this.editionVerrou.assertFormuleSportiveModifiable(editionId);
    const { apercu, grille, date, remplacer } = await this.preparer(
      editionId,
      dto,
    );
    const { supprimes, crees } = await this.creneaux.remplacerGrille(
      editionId,
      { activiteId: dto.activiteId, date },
      remplacer,
      grille.map((c) => ({
        activiteId: dto.activiteId,
        date,
        heureDebut: c.debut,
        dureeMin: apercu.parametres.dureeMin,
      })),
    );
    return { ...apercu, supprimes, crees };
  }

  private async preparer(
    editionId: number,
    dto: GenererGrilleCreneauxDto,
  ): Promise<Preparation> {
    const [activites, jours] = await Promise.all([
      this.activites.findByEdition(editionId),
      this.jours.findByEdition(editionId),
    ]);
    const activite = activites.find((a) => a.id === dto.activiteId);
    if (!activite) {
      throw new NotFoundException(
        `Activité ${dto.activiteId} introuvable pour l'édition ${editionId}`,
      );
    }
    const jour = jours.find((j) => j.id === dto.jourId);
    if (!jour) {
      throw new NotFoundException(
        `Jour ${dto.jourId} introuvable pour l'édition ${editionId}`,
      );
    }

    const plages = await this.resoudrePlages(editionId, dto);
    const parametres: ParametresGrille = {
      plages,
      capacite: dto.capacite ?? activite.capaciteParallele,
      decalageMin: dto.decalageMin ?? 0,
      dureeMin: dto.dureeMin ?? activite.dureeParEquipeMin,
    };

    let grille: CreneauGrille[];
    try {
      grille = calculerGrille(parametres);
    } catch (err) {
      if (err instanceof GrilleInvalideError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const date = jour.date;
    const jourCle = jourDe(date);
    const remplacer = dto.remplacerLibres ?? false;
    const duJour = (await this.creneaux.findByEdition(editionId)).filter(
      (c) => c.activiteId === activite.id && jourDe(c.date) === jourCle,
    );
    const libres = duJour.filter(
      (c) => c.statut === CreneauActiviteStatut.LIBRE,
    );
    const conserves = remplacer
      ? duJour.filter((c) => c.statut !== CreneauActiviteStatut.LIBRE)
      : duJour;

    const analyse = analyserGrille(grille, {
      journee: { debut: jour.heureDebut, fin: jour.heureFin },
      existants: conserves.map((c) => ({
        id: c.id,
        debut: c.heureDebut,
        fin: new Date(c.heureDebut.getTime() + c.dureeMin * 60_000),
      })),
    });

    const apercu: ApercuGrille = {
      activiteId: activite.id,
      jourId: jour.id,
      date: jourCle,
      parametres: {
        capacite: parametres.capacite,
        decalageMin: parametres.decalageMin,
        dureeMin: parametres.dureeMin,
        plages: plages.map((p) => ({
          debut: p.debut.toISOString(),
          nbCreneaux: p.nbCreneaux,
        })),
      },
      creneaux: analyse.creneaux.map((c) => ({
        index: c.index,
        plage: c.plage,
        groupe: c.groupe,
        place: c.place,
        debut: c.debut.toISOString(),
        fin: c.fin.toISOString(),
        horsJournee: c.horsJournee,
        chevauche: c.chevauche,
      })),
      nbHorsJournee: analyse.nbHorsJournee,
      nbChevauchements: analyse.nbChevauchements,
      nbLibresRemplaces: remplacer ? libres.length : 0,
      nbConfirmesConserves: duJour.length - libres.length,
    };
    return { apercu, grille, date, remplacer };
  }

  /** G4 : plages explicites, sinon une plage `heureDebut` × `nbCreneaux` (défaut nbPlacesMax). */
  private async resoudrePlages(
    editionId: number,
    dto: GenererGrilleCreneauxDto,
  ): Promise<ParametresGrille['plages']> {
    if (dto.plages && dto.plages.length > 0) {
      const plages = dto.plages.map((p) => ({
        debut: new Date(p.debut),
        nbCreneaux: p.nbCreneaux,
      }));
      const total = plages.reduce((s, p) => s + p.nbCreneaux, 0);
      if (dto.nbCreneaux != null && dto.nbCreneaux !== total) {
        throw new BadRequestException(
          `Le nombre de créneaux (${dto.nbCreneaux}) diffère du total des plages (${total}).`,
        );
      }
      return plages;
    }
    if (!dto.heureDebut) {
      throw new BadRequestException(
        "L'heure de début est obligatoire sans plages.",
      );
    }
    const nbCreneaux =
      dto.nbCreneaux ??
      (await this.getParametresSportifs.execute(editionId)).nbPlacesMax;
    return [{ debut: new Date(dto.heureDebut), nbCreneaux }];
  }
}
