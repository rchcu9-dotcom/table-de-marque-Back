import { Type } from 'class-transformer';
import {
  Allow,
  IsDefined,
  IsIn,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { LANGUES, type Langue } from '../../domain/types';

const ENDPOINT_MAX = 2000;

export class EndpointDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(ENDPOINT_MAX)
  endpoint: string;
}

/** base64url, avec ou sans remplissage : 65 octets (p256dh) et 16 octets (auth). */
export class ClesAbonnementDto {
  @Matches(/^[A-Za-z0-9_-]{87}=?$/, { message: 'p256dh invalide' })
  p256dh: string;

  @Matches(/^[A-Za-z0-9_-]{22}(==)?$/, { message: 'auth invalide' })
  auth: string;
}

/** Forme de `PushSubscription.toJSON()`. */
export class AbonnementNavigateurDto extends EndpointDto {
  /** Ajouté par les navigateurs. Accepté et ignoré : sinon forbidNonWhitelisted répondrait 400. */
  @Allow()
  expirationTime?: unknown;

  @IsDefined()
  @ValidateNested()
  @Type(() => ClesAbonnementDto)
  keys: ClesAbonnementDto;
}

export class AbonnerDto {
  /** Identifiant de GET /equipes, c'est-à-dire le nom de l'équipe. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  equipeId: string;

  @IsIn(LANGUES)
  langue: Langue;

  @IsDefined()
  @ValidateNested()
  @Type(() => AbonnementNavigateurDto)
  abonnement: AbonnementNavigateurDto;
}
