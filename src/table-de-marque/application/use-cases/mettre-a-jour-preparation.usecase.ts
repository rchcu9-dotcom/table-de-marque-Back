import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MatchStreamService } from '@/hooks/match-stream.service';
import { NotifierAppel } from '@/notifications/domain/notifier-appel';
import { MatchPreparation } from '../../domain/entities/match-preparation.entity';
import { MatchLiveEtat } from '../../domain/enums/match-live-etat.enum';
import {
  MATCH_LIVE_REPOSITORY,
  MatchLiveRepository,
} from '../../domain/repositories/match-live.repository';
import {
  MATCH_PREPARATION_REPOSITORY,
  MatchPreparationRepository,
} from '../../domain/repositories/match-preparation.repository';
import { MettreAJourPreparationDto } from '../dto/mettre-a-jour-preparation.dto';
import {
  MatchPreparationView,
  toPreparationView,
} from '../mappers/match-preparation.view';

/** La préparation n'a de sens qu'avant le coup d'envoi. */
const ETATS_MODIFIABLES: ReadonlySet<MatchLiveEtat> = new Set([
  MatchLiveEtat.PLANIFIE,
  MatchLiveEtat.ANNONCE,
]);

@Injectable()
export class MettreAJourPreparationUseCase {
  constructor(
    @Inject(MATCH_PREPARATION_REPOSITORY)
    private readonly prepRepo: MatchPreparationRepository,
    @Inject(MATCH_LIVE_REPOSITORY)
    private readonly matchLiveRepo: MatchLiveRepository,
    private readonly streamService: MatchStreamService,
    private readonly notifier: NotifierAppel,
  ) {}

  async execute(
    numMatch: number,
    dto: MettreAJourPreparationDto,
    userId: number | null,
  ): Promise<MatchPreparationView> {
    // @IsOptional() laisse passer null : null vaut « champ absent ».
    if (
      dto.equipe1Appelee == null &&
      dto.equipe2Appelee == null &&
      dto.feuillesVerifiees == null &&
      dto.arbitresPresents == null
    ) {
      throw new BadRequestException('Aucun élément de préparation à modifier');
    }

    const [equipes, live, existing] = await Promise.all([
      this.prepRepo.findEquipesDuMatch(numMatch),
      this.matchLiveRepo.findByNumMatch(numMatch),
      this.prepRepo.findByNumMatch(numMatch),
    ]);

    if (!equipes) {
      throw new NotFoundException(`Match ${numMatch} introuvable`);
    }

    const etat = live?.etat ?? MatchLiveEtat.PLANIFIE;
    if (!ETATS_MODIFIABLES.has(etat)) {
      throw new ConflictException(
        `Préparation figée : le match ${numMatch} est à l'état '${etat}'`,
      );
    }

    if (dto.equipe1Appelee === true && equipes.equipeId1 === null) {
      throw new UnprocessableEntityException(
        "Équipe 1 non résolue : impossible de l'appeler",
      );
    }
    if (dto.equipe2Appelee === true && equipes.equipeId2 === null) {
      throw new UnprocessableEntityException(
        "Équipe 2 non résolue : impossible de l'appeler",
      );
    }

    const now = new Date();
    const current = existing ?? MatchPreparation.vide(numMatch);

    const saved = await this.prepRepo.upsert(
      new MatchPreparation(
        numMatch,
        this.appel(current.equipe1AppeleeAt, dto.equipe1Appelee, now),
        this.appel(current.equipe2AppeleeAt, dto.equipe2Appelee, now),
        dto.feuillesVerifiees ?? current.feuillesVerifiees,
        dto.arbitresPresents ?? current.arbitresPresents,
        userId,
        now,
      ),
    );

    // Dès l'enregistrement : une diffusion en échec ne doit pas empêcher la notification.
    if (dto.equipe1Appelee === true && !current.equipe1AppeleeAt) {
      this.signalerAppel(numMatch, equipes.equipeId1, now);
    }
    if (dto.equipe2Appelee === true && !current.equipe2AppeleeAt) {
      this.signalerAppel(numMatch, equipes.equipeId2, now);
    }

    const view = toPreparationView(saved, equipes);
    this.streamService.emit(
      { type: 'match-preparation', ...view, timestamp: Date.now() },
      { retain: false },
    );
    return view;
  }

  /** Nouvel appel seulement : un second clic garde l'heure du premier et ne notifie pas. */
  private signalerAppel(
    numMatch: number,
    taEquipeId: number | null,
    appelAt: Date,
  ): void {
    if (taEquipeId === null) return;
    this.notifier.signaler({
      type: 'VESTIAIRE',
      activite: numMatch,
      taEquipeId,
      appelAt,
    });
  }

  /**
   * true  : appel, en gardant l'heure du premier appel (idempotent, deux postes
   *         peuvent cliquer en même temps) ;
   * false : annulation ;
   * absent (undefined ou null) : inchangé.
   */
  private appel(
    actuel: Date | null,
    demande: boolean | null | undefined,
    now: Date,
  ): Date | null {
    if (demande == null) return actuel;
    if (demande === false) return null;
    return actuel ?? now;
  }
}
