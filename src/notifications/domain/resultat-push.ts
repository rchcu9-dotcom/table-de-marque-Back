export type ReponsePush =
  | { statut: number; retryAfter?: string }
  /** Aucune réponse HTTP : code d'erreur réseau, ou nom de l'erreur. */
  | { erreur: string };

export type ResultatPush =
  | { issue: 'ENVOYE'; code: string }
  /** 404, 410 : l'abonnement n'existe plus. */
  | { issue: 'ABONNEMENT_MORT'; code: string }
  | { issue: 'REESSAYER'; code: string; attendreMs?: number }
  /** Refus définitif, ou résultat inconnu : le message a pu partir, un nouvel essai le doublerait. */
  | { issue: 'ABANDON'; code: string };

/** Erreurs survenues avant l'établissement de la connexion : rien n'a pu être envoyé. */
const JAMAIS_PARTI: readonly string[] = [
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
];

/** Envoi clos sans avoir été tenté : hors délai, ou appareil désabonné. */
export const CODE_EXPIRE = 'EXPIRE';
export const CODE_DESABONNE = 'DESABONNE';

/**
 * Codes d'un ECHEC dont on est sûr que le message n'a pas été livré : un rappel après annulation peut
 * le relancer sans risque de doublon. S'y ajoutent les refus HTTP (REFUS_HTTP).
 */
export const CODES_JAMAIS_LIVRE: readonly string[] = [
  CODE_EXPIRE,
  CODE_DESABONNE,
  ...JAMAIS_PARTI,
];
/** Motif valable en JavaScript et en SQL. */
export const REFUS_HTTP = '^[45][0-9][0-9]$';

export function classerResultat(
  reponse: ReponsePush,
  maintenant: Date = new Date(),
): ResultatPush {
  if ('erreur' in reponse) {
    const code = reponse.erreur;
    return {
      issue: JAMAIS_PARTI.includes(code) ? 'REESSAYER' : 'ABANDON',
      code,
    };
  }
  const { statut } = reponse;
  const code = String(statut);
  if (statut >= 200 && statut < 300) return { issue: 'ENVOYE', code };
  if (statut === 404 || statut === 410) {
    return { issue: 'ABONNEMENT_MORT', code };
  }
  if (statut === 429 || statut >= 500) {
    return {
      issue: 'REESSAYER',
      code,
      attendreMs: lireRetryAfter(reponse.retryAfter, maintenant),
    };
  }
  return { issue: 'ABANDON', code };
}

/** Secondes ou date HTTP. */
function lireRetryAfter(
  brut: string | undefined,
  maintenant: Date,
): number | undefined {
  if (!brut) return undefined;
  if (/^\d+$/.test(brut.trim())) return Number(brut) * 1000;
  const date = Date.parse(brut);
  return Number.isNaN(date)
    ? undefined
    : Math.max(0, date - maintenant.getTime());
}
