# Estacasino

Casino social **100 % fictif** : blackjack, roulette, poker et machine à sous avec des jetons sans valeur, des rooms privées par code de 5 lettres, des classements saisonniers et une boutique payée via Stripe (cosmétiques, packs de jetons et forfait saison).

- **Front** : React + Vite (`src/client`)
- **Serveur** : un Worker Cloudflare avec Hono (`src/worker`)
- **Temps réel** : Durable Objects, un par room (`src/worker/rooms`)
- **Base de données** : Cloudflare D1 (`migrations/`)
- **Règles partagées** : cartes, blackjack, roulette, poker, machine à sous, avatars, boutique (`src/shared`)
- **Machine à sous** : mathématiques dans `src/shared/machine.ts` (simulées pour un taux de redistribution d'environ 95 %, voir `machine.test.ts` ; au classement général, un lancer compte au plus 50 fois la mise), rendu et mise en scène dans `src/client/machine/`

Voir aussi `docs/recap-projet.md` (produit) et `docs/architecture.md` (technique).

## Développement local

```bash
npm install
```

```bash
npm run dev
```

Le site tourne sur http://localhost:8787 avec une base D1 et des Durable Objects simulés en local. Après une modification du front, relancez `npm run dev`, ou travaillez avec rechargement à chaud : `npx wrangler dev` dans un terminal et `npm run dev:client` dans un autre (http://localhost:5173).

Pour tester les achats en local, créez un fichier `.dev.vars` (ignoré par git) :

```
APP_URL=http://localhost:8787
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Vérifications :

```bash
npm run typecheck
```

```bash
npm test
```

## Mise en ligne sur Cloudflare

### 1. Créer la base D1

Dans le tableau de bord Cloudflare (Storage & Databases → D1 → Create), créez une base nommée `estacasino`, ou en ligne de commande :

```bash
npx wrangler d1 create estacasino
```

Copiez l'identifiant obtenu dans `wrangler.jsonc` (`database_id`), puis commitez.

### 2. Brancher le dépôt GitHub

Workers & Pages → Create → Import a repository → `estacasino`, puis :

- **Build command** : `npm run build`
- **Deploy command** : `npx wrangler d1 migrations apply estacasino --remote && npx wrangler deploy`

Chaque push sur la branche de production redéploie le site et applique les nouvelles migrations de base de données.

### 3. Variables et secrets

| Nom | Type | Où le définir |
|---|---|---|
| `APP_URL` | Variable | Dans `wrangler.jsonc` (`vars`) : l'URL publique : `https://estacasino.com` |
| `STRIPE_SECRET_KEY` | **Secret** | Worker → Settings → Variables and Secrets → Add → type *Secret* |
| `STRIPE_WEBHOOK_SECRET` | **Secret** | Idem |
| `TURNSTILE_SITE_KEY` | Variable | Optionnel : clé publique Turnstile (anti-robots), dans `wrangler.jsonc` (`vars`) |
| `TURNSTILE_SECRET` | **Secret** | Optionnel : clé secrète Turnstile. Sans ces deux clés, pas de vérification anti-robot |

Les bindings `DB`, `ROOMS_BLACKJACK` et `ROOMS_ROULETTE` sont créés automatiquement à partir de `wrangler.jsonc`. Tant que `STRIPE_SECRET_KEY` n'est pas défini, la boutique s'affiche avec « Bientôt disponible ».

### 4. Stripe

1. **Stripe Tax** : Settings → Tax → activez-le et ajoutez votre immatriculation (France). Les prix sont envoyés en *TVA incluse* (`tax_behavior: inclusive`) : le prix affiché est le prix payé.
2. **Webhook** : Developers → Webhooks → Add endpoint
   - URL : `https://estacasino.com/api/stripe/webhook`
   - Événements : `checkout.session.completed` et `checkout.session.async_payment_succeeded`
   - Copiez le *Signing secret* (`whsec_…`) dans le secret `STRIPE_WEBHOOK_SECRET`.
3. Les produits n'ont pas besoin d'être créés dans Stripe : le catalogue est dans `src/shared/boutique.ts` et chaque paiement est créé avec son prix.

### 5. Nom de domaine

Worker → Settings → Domains & Routes → Add → Custom domain. Pensez à mettre à jour `APP_URL` et l'URL du webhook Stripe.

## Opérations courantes

### Nommer un administrateur

```bash
npx wrangler d1 execute estacasino --remote --command "UPDATE joueurs SET role = 'admin' WHERE pseudo = '<pseudo>'"
```

L'onglet « Admin » apparaît alors dans l'en-tête (page `/admin`) : chercher un joueur, voir ses jetons et ses achats, **lui ajouter ou retirer des jetons** (motif obligatoire, sans effet sur les gains de saison), lui donner un mot de passe provisoire, suspendre ou réactiver son compte, **le masquer des classements** (il joue normalement mais n'apparaît plus dans aucun classement — général, par jeu, événements — et ne peut plus remporter de titre de fin de saison ; ses gains sont gardés et réapparaissent si on le remet). Chaque action est enregistrée dans un journal.

### Protection anti-robots (Turnstile)

Tableau de bord Cloudflare → *Turnstile* → *Add widget* (domaine `estacasino.com`, mode « Managed »). Mettez la clé publique dans `TURNSTILE_SITE_KEY` (`wrangler.jsonc`) et la clé secrète dans le secret `TURNSTILE_SECRET`. La vérification s'active alors sur l'inscription et la réinitialisation du mot de passe.

### Mot de passe oublié

Le joueur utilise d'abord son **code de secours** (donné à l'inscription) sur la page « Mot de passe oublié ». S'il l'a perdu aussi :

```bash
npm run reset-password -- <pseudo>
```

Le script écrit un mot de passe provisoire dans la base en ligne et l'affiche ; transmettez-le au joueur. Ajoutez `--local` pour la base de développement. Plus simple : le bouton « Mot de passe provisoire » de l'espace admin.

### Mode Noël (espace Admin → « Mode Noël »)

Interrupteur **Désactivé / Aperçu (admins) / Activé** et période (par défaut du 20 décembre 2026 à 00 h au 7 janvier 2027 à 00 h, heure de Paris). « Activé » avant le début : les admins le voient déjà, les joueurs à partir de la date de début ; tout s'arrête seul à la fin. Pendant la période : neige légère (hors tables de jeu, chaque joueur peut l'arrêter depuis la carte du lobby), guirlande sous l'en-tête, carte « fêtes » dans le lobby (compte à rebours jusqu'à Noël, puis « Bonne année »). À sa première visite, chaque joueur reçoit le **thème de table « Noël »**, un **bonnet** et un **pull de Noël** pour son avatar (inventaire, origine « noel ») : une fenêtre propose de tout enfiler d'un clic. Ces pièces ne sont jamais vendues en boutique et restent acquises après les fêtes. Aucun effet sur le jeu ni les jetons. Code : `src/shared/noel.ts`, `src/worker/noel.ts`, `src/client/components/Noel.tsx`.

### Événements (espace Admin → « Événements »)

Trois types proposés dans l'Admin (un quatrième, le calendrier, est en réserve) :

| Type | Ce qu'il fait |
|---|---|
| Boost (heure dorée) | Pendant l'événement, récompenses des défis et/ou bonus quotidien multipliés (×1 à ×5) |
| Défi collectif | Un total commun (parties ou jetons misés, un jeu ou tous) ; si la cible est atteinte, chaque participant récupère la récompense |
| Classement éclair | Classement sur la durée de l'événement (gains nets ou parties) ; le podium est payé automatiquement à la fin (tâche planifiée), ou tout de suite avec « Clôturer » |
| Calendrier de cadeaux | Une case de jetons à ouvrir chaque jour. **Masqué dans l'Admin** (`TYPES_ADMIN`) : la mécanique est conservée pour une future offre payante |

Chaque événement a une **visibilité** : *Brouillon* (invisible), *Test* (visible et actif pour les admins seulement, pour vérifier), *En ligne* (tous les joueurs). Tant qu'aucun événement n'est en ligne, rien ne change pour les joueurs : ni bandeau, ni carte, ni requête de plus. Une option envoie une notification au démarrage. Les récompenses sont des jetons (type « evenement » dans l'historique) et ne comptent pas dans les gains de saison ; jamais de lot réel. Un changement de visibilité peut mettre jusqu'à 20 secondes à se propager.

### Fin de saison : champions et palmarès

Une saison peut prévoir des **récompenses de fin** (Admin → carte « Saison » → Programmer, ou migration). À la fin, la tâche planifiée (dans le quart d'heure) verse les jetons, une seule fois : le **champion du classement général** reçoit le montant « général », le **premier de chaque jeu** (blackjack, roulette, poker, machine) le montant « par jeu », sauf s'il est déjà le champion général (il garde le titre et le badge). Il faut au moins 5 parties pour être classé. Les champions reçoivent une notification, apparaissent dans une carte « Palmarès » du lobby pendant 7 jours et portent un **badge** pendant toute la saison suivante : « Champion S1 » dans tous les onglets du classement, « Champion blackjack S1 » (etc.) dans l'onglet de leur jeu. La saison suivante est créée pour commencer à la même minute : aucun trou.

La fin de la **Saison 1** est programmée par la migration 0011 : **lundi 30 novembre 2026 à 23 h 59** (heure de Paris), 25 000 jetons au champion général, 10 000 au premier de chaque jeu ; la Saison 2 démarre à la même minute.

### Bilan de fin de saison

À la première connexion d'un compte après une fin de saison récompensée (pendant 30 jours), une animation plein écran : « Fin de la Saison 1 », son rang et ses gains, confettis, badges et jetons s'il est champion, le palmarès, puis « Bienvenue dans la Saison 2 ». Vue une seule fois par compte (colonne `joueurs.bilan_vu`, migration 0014), même sur un autre appareil ; les comptes créés après la fin de la saison ne la voient pas. Code : `src/client/components/BilanSaison.tsx`, `bilanSaisonPour` dans `src/worker/saisons.ts`.

### Paris sportifs (option fantôme)

Désactivés par défaut : ni carte, ni page (introuvable), ni onglet au classement. Une fois activés, une carte « Paris sportifs » apparaît parmi les tables de l'écran principal (comme la machine à sous). Admin → « Paris sportifs » : interrupteur **Désactivé / Test (admins) / Ouvert à tous**, et saisie des rencontres (sport, compétition, équipes, coup d'envoi, cotes 1 / N / 2 ; N vide s'il n'y a pas de nul). Les joueurs parient jusqu'au coup d'envoi, au plus la mise maximum de leur ligue par rencontre ; la cote est figée au moment du pari. Après le match, l'admin saisit le résultat : les gagnants reçoivent mise × cote ; une rencontre annulée rembourse toutes les mises. L'Admin indique la marge des cotes saisies (au-dessous de 100 %, les parieurs gagnent en moyenne). Règles communes : pas de pari sur une cote inférieure à 1,10, 5 000 jetons au plus par match (ou moins si la ligue le prévoit), cotes plafonnées à 6. Les paris comptent dans le classement général (gain net, une partie par pari) et ont leur propre onglet « Paris sportifs », classé dès le premier pari réglé, avec un titre de champion en fin de saison (au moins 1 pari). Code : `src/shared/paris.ts`, `src/worker/paris.ts`, `src/client/pages/Paris.tsx`, migrations 0012 et 0013.

#### Matchs de foot automatiques (API-Football)

1. Créer un compte gratuit sur https://dashboard.api-football.com (offre Free : 100 requêtes par jour) et copier la clé.
2. Cloudflare → Workers → estacasino → Settings → Variables and Secrets → **Add** → type *Secret*, nom `API_FOOTBALL_KEY`, valeur = la clé. Ne jamais la mettre dans le code ni la coller dans une discussion.
3. Admin → Paris sportifs → « Tester la connexion ». L'offre gratuite peut limiter les saisons accessibles : « Chercher les matchs de demain » montre tout de suite si les matchs et les cotes arrivent.

Ensuite, tout est automatique (tâche planifiée toutes les 15 minutes, au plus 90 requêtes par jour, 8 par minute et une toutes les 7 secondes : l'API refuse aussi les rafales ; une sélection refusée est retentée seule 30 minutes plus tard) :
- vers 10 h, les 2 matchs les plus intéressants du lendemain sont choisis (Ligue des champions, Ligue 1, grands championnats, Coupe de France ; équipes populaires, affiches, soirée, match serré), entre 12 h et 23 h. Ils apparaissent dans l'Admin comme « proposés », avec des remplaçants : Valider et ouvrir, Remplacer par…, Retirer, Cotes (recalcul) ;
- sans intervention, leurs paris s'ouvrent la veille à 20 h ; « Annuler » (suspendre) empêche cette ouverture ;
- cotes Estacasino : moyenne des bookmakers sans leur marge, puis 95 % redistribués (cote = 0,95 / probabilité, arrondie vers le bas, entre 1,01 et 6). Elles sont recalculées une fois le matin du match ; un pari garde sa cote ;
- environ 2 h après le coup d'envoi, le résultat du temps réglementaire est lu et les gagnants payés ; un match reporté, annulé ou arrêté est remboursé.

Rien de tout cela n'est visible des joueurs tant que l'option est sur « Désactivé ». Code : `src/shared/foot.ts` (sélection et cotes, testés), `src/worker/foot.ts`.

### Passer à une nouvelle saison

**Le plus simple : espace Admin → carte « Saison ».** Choisissez le nom, la fin prévue et, si besoin, une remise à niveau des soldes, retapez le nom pour confirmer, et c'est fait (action inscrite au journal). La commande ci-dessous fait la même chose depuis un terminal.

La saison en cours est clôturée (son classement reste archivé en base) et la nouvelle commence avec un classement vide. Les soldes sont conservés d'une saison à l'autre. Aperçu, sans rien changer :

```bash
npm run nouvelle-saison -- --nom "Saison 2"
```

Puis, pour l'exécuter, la même commande avec `--confirmer`. Options : `--fin AAAA-MM-JJ` (fin prévue affichée, par défaut le 31/12/2027), `--solde 20000` pour remettre exceptionnellement tous les soldes à un montant (utilisé au lancement de la Saison 1), `--local` pour la base de développement. À lancer quand personne n'est attablé : un tapis de poker en cours serait rendu à son joueur en plus du nouveau solde.

## Règles du produit à ne jamais casser

- Les jetons, achetés ou gagnés, n'ont **aucune valeur** : jamais de retrait, de conversion en argent ou en lots, ni de transfert entre joueurs.
- Les jetons achetés passent uniquement par le webhook Stripe (`crediterAchatJetons`, `forfaits_saison`), crédités une seule fois par session de paiement.
- Plafond de 5 packs de jetons par 24 heures (`PLAFOND_PACKS_JOUR`).
- Tous les tirages sont faits sur le serveur (`crypto.getRandomValues`), jamais dans le navigateur.
