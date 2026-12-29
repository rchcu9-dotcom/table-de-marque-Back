# Notifications push : appels d'équipe, repas et buts

Prévient les visiteurs abonnés quand l'équipe qu'ils suivent est appelée au vestiaire ou au challenge du jour 1,
15 minutes avant son repas, et à chaque but de ses matchs. Un seul abonnement pour tout, sans réglage par type.
Décisions : ADR-010.

## Routes (publiques)

| Route | Corps | Réponse |
|---|---|---|
| `GET /notifications/configuration` | aucun | `{ active, clePublique }` |
| `POST /notifications/abonnement` | `{ equipeId, langue, abonnement: { endpoint, keys: { p256dh, auth } } }` | 200 `{ equipeId }` ; 400, 404 équipe inconnue, 429, 503 inactive ou plafond atteint |
| `POST /notifications/abonnement/etat` | `{ endpoint }` | 200 `{ equipeId }`, `null` si inconnu |
| `POST /notifications/desabonnement` | `{ endpoint }` | 204, même si l'abonnement n'existe plus |

- `equipeId` est l'identifiant de `GET /equipes`. `langue` vaut `fr` ou `en` : le site envoie `fr` si
  le navigateur est en français, `en` sinon.
- Un appareil suit une seule équipe : un nouvel abonnement remplace le précédent.
- Seules les adresses des services push connus sont acceptées (`domain/domaines-push.ts`). Un refus journalise l'hôte seul.
- Message reçu par le service worker : `{ version: 1, titre, texte, url, tag }`.

## Suppression d'un abonnement

Le site désabonne d'abord le navigateur, puis appelle `desabonnement` (un essai, 5 s au plus). Tant que les deux n'ont
pas réussi, l'adresse reste dans le `localStorage` de l'appareil (`push-suppressions`, 10 au plus). La demande est reprise
à l'ouverture du site, au retour sur la page et au retour du réseau. Un 400 n'est pas repris.

## Quand la fonction est-elle active ?

Il faut les clés VAPID, les tables `push_abonnements` et `push_envois`, un planning public et un tournoi non terminé.
Sinon `active` vaut `false`, le site masque l'entrée et rien n'est envoyé. L'appel de l'équipe fonctionne toujours.

## Variables

| Variable | Rôle |
|---|---|
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Paire de clés, une par environnement : `npx web-push@3.6.7 generate-vapid-keys` |
| `VAPID_SUBJECT` | Contact, `mailto:…` ou `https://…` |
| `NOTIFICATIONS_THROTTLE_LIMIT` | Requêtes par IP et par fenêtre, 60 par défaut |

Les clés vont dans les secrets Azure et Cloud Run. Changer de paire recrée les abonnements à la prochaine visite de chaque appareil.

## Envoi

Au plus une fois par appareil et par activité. Un échec passager est réessayé à 15 s, 1, 3, 6 et 9 min, puis
abandonné 10 min après l'appel. Une adresse expirée (404, 410) est supprimée.

- **Rappel après annulation** : seuls les appareils qui n'ont sûrement rien reçu sont prévenus. Un envoi au résultat
  inconnu n'est jamais relancé.
- **Coupure de la base** : la création des envois est tentée 3 fois en 6 s, et la file reprend après 5 s, puis de moins en
  moins souvent (60 s au plus). Un lot réservé mais pas parti est rendu à la file.
- Jusqu'à 4 lots de 50 partent en même temps.

- **Deux voies indépendantes** : les appels ont 4 lots, les repas et les buts en ont 2 à eux, avec leurs propres
  connexions. Ils ne retardent donc pas un appel.

## Repas

Il n'y a pas d'appel au repas : le back relit les horaires du planning public toutes les 30 s et annonce le repas
15 minutes avant. Rattrapage possible jusqu'à 5 minutes avant, puis plus rien ne part.

- **Instance toujours active, CPU permanent** pendant le tournoi (Cloud Run et Azure). Sinon l'annonce part en retard ou jamais.
- **Le libellé de l'activité doit contenir « repas »** (casse et accents ignorés). Un repas renommé « Déjeuner » n'est
  pas annoncé : vérifier le catalogue avant le tournoi.
- Une place (« 1er Poule A ») est annoncée dès que l'équipe est connue.
- Repas supprimé, déplacé ou donné à une autre équipe avant l'envoi : annulé. Un repas déplacé est annoncé à sa nouvelle
  heure. Reconfirmer le planning sans changer l'heure n'envoie rien de plus.

## Buts

- Envoi à l'ajout d'un but, aux abonnés des deux équipes, en 5v5 comme en 3v3. Le score est celui du moment de l'envoi.
- Rien pour une correction, une suppression, ou un but ajouté après une première validation du résultat.
- Un but supprimé avant son envoi n'est pas annoncé. Un nouvel essai est abandonné si un but plus récent existe.
- Sur le téléphone, chaque but remplace le précédent du même match.

## Déploiement et retour arrière

La version précédente du back prend un repas ou un but pour un appel au challenge. Ne pas déployer pendant les matchs ni
dans les 15 minutes avant un repas. Avant un retour arrière :
```sql
DELETE FROM push_envois WHERE type IN ('REPAS', 'BUT');
```

## Copie de base et répétitions

- **Un but d'essai prévient les vrais abonnés** de l'environnement : répéter sur staging.

- **Après une copie de la prod vers le test**, vider les deux tables **avant** de démarrer staging. Elles contiennent les
  adresses de vrais parents.
  ```sql
  DELETE FROM push_envois;
  DELETE FROM push_abonnements;
  ```
- **Après une répétition**, la trace d'un appel empêche de prévenir de nouveau pour le même match ou le challenge. Pour les
  matchs, reconfirmer le planning supprime ces traces. Sinon, supprimer les lignes de `push_envois` de l'édition.
  L'appel au challenge ne s'annule pas : effacer aussi `appelee_at` dans `challenge_passages`.
- En prod, uniquement par le runner gardé, avec l'accord de Lionel. Préférer staging pour répéter.

## Mise en place de la base de test

```bash
pnpm run db:test:notifications:apply --target=rchcu11_tournoi_test --dry-run   # essai à blanc
pnpm run db:test:notifications:apply --target=rchcu11_tournoi_test             # application
```

`pnpm run db:test:notifications:smoke --target=rchcu11_tournoi_test` contrôle la file sur le vrai MariaDB. Il utilise des
tables temporaires et un faux service push : rien ne reste en base, et la migration n'a pas besoin d'être appliquée.

Cette base est aussi celle de staging. Toute base hors `*_test` est refusée.
En prod : runner gardé `back/scripts/prod-bascule/`, avec l'accord de Lionel.
