# Événements de match : API de lecture et webhook (v1)

Contrat pour un système externe, par exemple un montage vidéo automatique. Décisions : ADR-009.
Guide d’intégration complet (architecture, code, recette) : `docs/guides/integration-webhook-evenements-match.md`.

Chaque action de la table de marque ajoute un événement au journal. Une ligne n'est jamais corrigée : une
correction ajoute un événement. Deux façons de les recevoir, avec **le même objet** :

- **API** `GET /v1/evenements` : lecture par curseur, source de référence ;
- **webhook** : un `POST` par événement, dès son enregistrement.

## L'événement

```json
{
  "id": 1042,
  "version": 1,
  "type": "BUT_AJOUTE",
  "numMatch": 12,
  "survenuAt": "2027-05-15T08:04:58.000Z",
  "precision": "CHRONO",
  "enregistreAt": "2027-05-15T08:06:30.120Z",
  "tempsJeuSecondes": 298,
  "score": { "equipe1": 2, "equipe2": 1 },
  "action": { "ref": "but:87", "equipeId": 4, "numeroJoueur": 9, "numerosAssists": [11] }
}
```

| Champ | Sens |
|---|---|
| `id` | Entier croissant, jamais réutilisé. Il peut y avoir des trous |
| `survenuAt` | Heure réelle de l'action : **celle à utiliser pour couper la vidéo** |
| `precision` | Fiabilité de `survenuAt`, voir plus bas |
| `enregistreAt` | Heure d'enregistrement, de quelques secondes à plusieurs minutes après un but |
| `tempsJeuSecondes` | Temps au chrono, ou `null` |
| `score` | Score **après** l'événement |
| `action` | Détail du but ou de la pénalité, sinon `null` |

Les dates sont en UTC, ISO 8601. Équipes, horaires et patinoires se lisent sur `GET /matches` (public).

### Types

| Type | Déclencheur | `tempsJeuSecondes` |
|---|---|---|
| `MATCH_ANNONCE` | annonce du match | `null` |
| `CHRONO_DEMARRE` | démarrage et chaque reprise | oui |
| `CHRONO_ARRETE` | chaque arrêt | oui |
| `CHRONO_CORRIGE` | chrono modifié à la main | nouvelle valeur |
| `BUT_AJOUTE`, `BUT_MODIFIE`, `BUT_SUPPRIME` | saisie, correction, suppression | oui |
| `PENALITE_AJOUTEE`, `PENALITE_MODIFIEE`, `PENALITE_SUPPRIMEE` | idem | oui |
| `MATCH_TERMINE` | fin du match | oui |
| `RESULTAT_VALIDE`, `RESULTAT_ROUVERT` | validation, réouverture | `null` |

### `action`

| Champ | Présent pour | Sens |
|---|---|---|
| `ref` | tous | `but:<n>` ou `penalite:<n>` : relie ajout, corrections et suppression |
| `equipeId` | tous | identifiant de l'équipe |
| `numeroJoueur` | tous | numéro de maillot du buteur ou du joueur pénalisé, `null` si inconnu |
| `numerosAssists` | buts | numéros des passeurs, `[]` sans passeur |
| `typePenaliteCode`, `dureeSecondes` | pénalités | type et durée |

Une modification porte l'état complet corrigé ; une suppression, l'état supprimé. Les joueurs sont mineurs :
aucun nom ni identifiant de joueur n'est transmis.

### `precision`

| Valeur | Sens | Couper dessus ? |
|---|---|---|
| `DIRECT` | geste de l'opérateur sur le chrono ou le match | oui |
| `CHRONO` | calculée à partir du temps de jeu et de l'historique du chrono, période en cours comprise | oui |
| `SAISIE` | calcul impossible : `survenuAt` = `enregistreAt` | **non** |

Un but ou une pénalité se saisit chrono en marche ou arrêté : l'événement peut donc arriver **avant** le
`CHRONO_ARRETE` de sa période. Un temps supérieur au chrono courant donne `SAISIE`.

Le chrono est à la seconde et dépend du geste de l'opérateur : **garder quelques secondes de marge** autour de
l'action. L'heure est celle du serveur : caler les caméras dessus, par exemple sur le premier `CHRONO_DEMARRE`.

## API

`GET /v1/evenements`, en-tête `Authorization: Bearer <jeton>`.

| Paramètre | Rôle |
|---|---|
| `numMatch` | limite à un match |
| `apres` | curseur : événements d'`id` supérieur |
| `limite` | 100 par défaut, 500 au plus |

```json
{ "evenements": [], "curseur": 1042, "suite": false }
```

Garder `curseur` et le renvoyer dans `apres`. `suite: true` : d'autres événements sont déjà disponibles.

- Un événement n'est lisible que **2 s** après son enregistrement. Le webhook peut donc arriver avant.
- `400` paramètre invalide ou inconnu, `401` jeton absent ou faux, `429` au-delà de 120 requêtes par minute et
  par adresse IP (attendre la durée de `Retry-After`).
- Les numéros de match sont réutilisés d'une saison à l'autre ; le journal est vidé entre deux saisons.

## Webhook

`POST` vers l'URL convenue, avec l'événement pour corps.

| En-tête | Contenu |
|---|---|
| `Authorization` | `Bearer <jeton du webhook>` |
| `X-RCHC-Evenement-Id` | `id` de l'événement |
| `X-RCHC-Horodatage` | heure de l'envoi, en secondes Unix |
| `X-RCHC-Signature` | `sha256=` + HMAC-SHA256 de `<horodatage>.<corps brut>` |

Répondre `2xx` en moins de **5 s**, puis traiter ensuite. Toute autre réponse, redirection comprise, est un échec.

**Relances** : 5 s, 30 s, 2 min, 10 min, 30 min, puis abandon. L'événement reste lisible par l'API. Ces délais sont
des minimums : une relance peut être retardée si le serveur est en veille.

**Au moins une fois, sans ordre garanti** : un événement peut arriver deux fois ou dans le désordre. Dédoublonner et
trier par `id`. Après une coupure, rattraper par l'API avec le dernier curseur.

### Vérifier la signature (Node.js)

La calculer sur le corps **brut**, avant tout `JSON.parse`, et refuser un horodatage trop ancien.

```js
const { createHmac, timingSafeEqual } = require('node:crypto');

function signatureValide(secret, enTetes, corpsBrut) {
  const horodatage = enTetes['x-rchc-horodatage'] ?? '';
  if (!(Math.abs(Date.now() / 1000 - Number(horodatage)) <= 300)) return false;
  const attendue = Buffer.from(
    'sha256=' + createHmac('sha256', secret).update(`${horodatage}.${corpsBrut}`).digest('hex'),
  );
  const recue = Buffer.from(enTetes['x-rchc-signature'] ?? '');
  return recue.length === attendue.length && timingSafeEqual(recue, attendue);
}
```

## Évolutions

Un nouveau champ ou un nouveau type peut apparaître en v1 : **ignorer ce qui n'est pas connu**. Renommer ou retirer un
champ, ou en changer le sens, donnera une v2.

## Configuration du back

| Variable | Rôle |
|---|---|
| `EVENEMENTS_API_TOKEN` | jeton de lecture ; absent : `401` pour tous |
| `EVENEMENTS_WEBHOOK_URL` | destinataire en `https` ; absente : aucun envoi |
| `EVENEMENTS_WEBHOOK_TOKEN` | jeton envoyé au destinataire |
| `EVENEMENTS_WEBHOOK_SECRET` | clé de signature |

- Générer chaque secret avec `openssl rand -hex 32`, et des valeurs différentes par environnement.
- Configuration du webhook incomplète : il est désactivé, avec un avertissement au démarrage. Le journal reste
  alimenté, mais ces événements ne seront pas envoyés après coup.
- Un seul back avec webhook actif par base de données : deux backs se partageraient les envois.
- Suivi en base : `match_evenements.envoi_statut` (`EN_ATTENTE`, `ENVOYE`, `ECHEC`, ou `NULL` sans webhook).
