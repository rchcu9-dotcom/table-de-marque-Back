import { createHash, timingSafeEqual } from 'crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { lireConfigEvenements } from '../evenements.config';

/** Empreintes de même longueur : la comparaison ne révèle ni le contenu ni la taille du jeton. */
function memeJeton(recu: string, attendu: string): boolean {
  const empreinte = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(empreinte(recu), empreinte(attendu));
}

/**
 * Jeton dédié de l'API des événements (`EVENEMENTS_API_TOKEN`). La route est `@Public()`
 * pour le guard global : ce guard est sa seule protection. Un JWT d'utilisateur est refusé.
 */
@Injectable()
export class JetonEvenementsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const entete = context.switchToHttp().getRequest<Request>()
      .headers.authorization;
    const recu = entete?.startsWith('Bearer ') ? entete.slice(7).trim() : '';
    const attendu = lireConfigEvenements().jetonApi;
    if (!attendu || !recu || !memeJeton(recu, attendu)) {
      throw new UnauthorizedException('Jeton manquant ou invalide');
    }
    return true;
  }
}
