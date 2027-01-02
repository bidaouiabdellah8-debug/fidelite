# Welfa (ولفة) : programme de points pour cafés et commerces de quartier (Maroc)

Le client gagne des points à chaque achat et les échange contre des produits offerts choisis par le commerçant.
Le plan complet est dans le document d'étude « Système de fidélité à points » (5 décembre 2026).

## État : semaine 9 (finitions avant l'essai en café)

- « Mes données » dans l'espace client : télécharger toutes ses données (fichier JSON) et supprimer son compte (loi 09-08). La suppression rend le compte anonyme : numéro, prénom, accords et codes de carte effacés, sessions fermées ; le registre des points reste, sans rien qui permette de retrouver la personne. Elle peut se réinscrire avec le même numéro
- Affiche du comptoir à imprimer (`/fr/commercant/affiche`, patron) : nom du commerce, QR d'inscription, textes en français et en arabe
- Tests en 3G lente (400 ms, 400 kbit/s) avec un processeur 4 fois plus lent : aucune police n'est plus téléchargée (Android a Roboto et une police arabe), pages de 356 à 156 Ko, chargement complet de 8,1 s à 4,1 s, premier affichage vers 1,4 s
- API : `GET /api/moi/donnees`, `POST /api/moi/supprimer`

## Semaine 8 (caisse hors connexion, conditions d'utilisation)

- Caisse hors connexion : si le réseau tombe au moment de « Donner les points », l'opération est gardée sur le téléphone (écran « Gardé hors connexion ») et envoyée dès le retour du réseau, toutes les 30 secondes ou avec « Envoyer maintenant ». Le QR est vérifié à l'heure du scan ; au-delà de 12 heures, l'opération est refusée
- Les opérations refusées au retour du réseau (QR déjà servi, plafond…) s'affichent en rouge sur la caisse
- Chaque QR signé ne rapporte qu'une seule fois, en ligne comme hors connexion, sauf si le gain est annulé (le serveur refait alors la saisie avec le même QR)
- L'échange d'une récompense exige toujours le réseau (le serveur doit vérifier le solde)
- Page `/fr/conditions` : brouillon des conditions d'utilisation et de la protection des données (loi 09-08), liée depuis le formulaire d'inscription. À faire relire ; les champs entre crochets sont à remplir (société, numéro CNDP, durée de conservation)

## Carte de base « Zellige » (une seule carte pour tous les commerces)

- Même dessin partout : 12 carreaux de zellige se colorent jusqu'à la prochaine récompense. Le douzième ne se colore que lorsque la récompense est vraiment atteinte
- Chaque commerce met son logo et choisit une couleur parmi 8 (texte blanc lisible sur toutes), avec un aperçu, dans l'espace commerçant (patron seulement). Sans logo, la carte montre les initiales
- Le navigateur réduit l'image (660 px pour Google Wallet, 144 px pour l'application) ; le serveur n'accepte que des PNG de cette taille. Le logo est gardé dans la base (`logos_commerces`), donc sauvegardé avec elle
- Le logo et la couleur sont aussi sur la page d'inscription et dans Google Wallet, avec l'image des carreaux mise à jour quand le solde change
- API : `GET/PUT /api/commerce/apparence`, `GET /api/logos/{commerce}`, `GET /api/zellige/{couleur}/{0 à 12}`

## Carte dans Apple Wallet (iPhone, sans abonnement Apple)

- Sur iPhone, chaque carte de « Mes cartes » a un bouton « Mettre dans Apple Wallet ». La page montre le nom du commerce et le code fixe (gain de points seulement) ; le client en fait une capture d'écran et l'iPhone crée la carte lui-même (iOS 27)
- Automatique à partir de l'iPhone 15 Pro avec Apple Intelligence ; sur les autres iPhone avec iOS 27, création à la main en scannant le code affiché sur un deuxième écran
- Les points et les offres ne se mettent pas à jour dans cette carte : ils restent dans « Mes cartes ». Aucune donnée ne part vers un service extérieur

## Semaine 7 (carte Google Wallet, Android)

- Bouton « Ajouter à Google Wallet » sur chaque carte de « Mes cartes ». Il n'apparaît que si Google Wallet est configuré sur le serveur
- La carte Wallet affiche le nom du commerce, le solde, le code fixe (gain de points seulement, jamais d'échange) et les offres si le client les a acceptées
- Les positions des boutiques (10 au plus) sont envoyées à Google : le téléphone peut afficher la carte quand le client passe près du commerce. Google choisit la distance et le texte, et le client doit autoriser la position. Aucune position du client n'arrive chez nous
- Synchronisation `npm run wallet:synchro` (toutes les 5 minutes avec cron) : soldes, offres et positions, seulement ce qui a changé ; une notification par nouvelle offre et par carte qui l'accepte (Google limite à 3 par carte et par 24 h)
- Configuration : `APP_URL`, `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_COMPTE_SERVICE` (voir `.env.example`)
- Avant la mise en ligne : créer le compte émetteur dans la Google Pay & Wallet Console et un compte de service Google Cloud ; Google doit valider la carte avant que le public puisse l'ajouter ; remplacer le bouton par le badge officiel « Add to Google Wallet » (règles de marque de Google)
- Essai sans serveur : `npm run wallet:essai` affiche un lien vers une carte d'exemple, à ouvrir sur un Android connecté avec un compte autorisé dans la console (mode démo). Il faut `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_FICHIER_CLE` (chemin du fichier JSON, qui reste sur l'ordinateur) et `WALLET_LOGO_URL` (image publique en https)
- API : `GET /api/moi/cartes/{id}/wallet` (redirige vers Google)

## Semaine 6 (tableaux de bord et alertes de fraude)

- Statistiques du patron (7, 30 ou 90 jours) : clients inscrits et nouveaux, taux de retour (clients revenus un autre jour), visites par jour, points donnés, points en attente chez les clients, récompenses servies et les plus demandées, activité par employé. Les gains annulés ne comptent pas ; les jours sont ceux du Maroc
- Console administrateur `/fr/admin` (en français seulement, usage interne) : chiffres de la plateforme, liste des commerces avec leur activité, création d'un commerce prêt à l'emploi (règles, boutique, patron et son PIN), changement de formule, suspension (ferme tout de suite les caisses ouvertes), journal des actions
- Compte administrateur créé en ligne de commande : `ADMIN_MOT_DE_PASSE='12 caractères minimum' npm run admin:creer -- abdo "Abdo"`. 5 erreurs de mot de passe : 15 minutes de blocage
- Alertes de fraude calculées par la tâche de nuit (et à la demande dans la console) : plus de 3 gains le même jour sur une carte, gain entre 0 h et 5 h, employé qui donne 3 fois plus de points que ses collègues sur 7 jours, client qui échange dans 3 commerces ou plus en 24 h. L'administrateur classe chaque alerte « normal » ou « fraude » ; rien n'est bloqué automatiquement
- API : `GET /api/statistiques`, `POST /api/admin/connexion`, `GET /api/admin/tableau`, `GET/POST /api/admin/commerces`, `PATCH /api/admin/commerces/{id}`, `GET/POST /api/admin/alertes`, `POST /api/admin/alertes/{id}`, `GET /api/admin/journal`

## Semaine 5 (récompenses)

- Le client appuie sur « Utiliser » : un QR d'échange s'affiche, valable 5 minutes et utilisable une seule fois. Rien n'est retiré tant que le serveur ne l'a pas scanné
- La caisse reconnaît toute seule le QR scanné : carte (gagner des points) ou récompense (« Servir : Café offert » en grand, points retirés)
- Le même code ne sert jamais deux fois, même scanné par deux serveurs en même temps ; une nouvelle demande remplace la précédente ; le code fixe Wallet et le QR personnel ne permettent pas d'échanger
- Catalogue géré par le patron : ajouter, changer le prix ou le stock, activer ou désactiver. Le prix d'une demande en cours reste celui du moment de la demande
- Tâche de nuit `npm run taches:nuit` : échanges expirés, points expirés après `validite_mois` sans visite (chaque visite repousse l'échéance), liste des rappels 14 jours avant (l'envoi viendra avec le fournisseur SMS/WhatsApp)
- API : `POST /api/echanges`, `GET /api/echanges/{id}`, `POST /api/echanges/{id}/annuler`, `POST /api/echanges/valider`, `GET/POST /api/recompenses`, `PUT /api/recompenses/{id}`

## Semaine 4 (préparer la carte Wallet)

- Code fixe par carte pour la future carte Google Wallet : il ne sert qu'à gagner des points chez ce commerce, avec les mêmes plafonds, et se renouvelle s'il fuit
- Le patron enregistre l'adresse et la position GPS de sa boutique (bouton « Utiliser ma position », vérification sur OpenStreetMap) ; positions hors du Maroc refusées
- API : `GET/PUT /api/boutique`

## Offres dans l'appli web

- Le patron publie une offre (titre en français, en arabe en option, détails, date de fin, 60 jours au plus, 5 offres en cours au plus) et voit combien de clients la verront
- Elle s'affiche dans « Mes cartes », seulement pour les clients qui ont accepté les offres **de ce commerce**
- L'accord se donne carte par carte (la case du formulaire dit « ce commerce ») et se retire d'un bouton sur la carte ; chaque changement est tracé
- Aucune position n'est reçue ni stockée
- API : `GET/POST /api/offres`, `POST /api/offres/{id}/retirer`, `POST /api/moi/cartes/{id}/offres`
- À venir : notification à l'approche sur Android avec Google Wallet ; iPhone plus tard (abonnement Apple)

## Semaine 3 (gagner des points)

- **Mon QR** (`/fr/moi/qr`) : QR personnel signé, valable 2 minutes, renouvelé tout seul ; une capture d'écran ne sert à rien
- **Caisse** (`/fr/commercant`) : scanner le QR avec la caméra ou taper le numéro, taper le montant, « +36 points » en grand avec le solde et la prochaine récompense
- Contrôles côté serveur : QR valide et récent, minimum d'achat, plafond par ticket, délai entre deux gains (10 min par défaut), plafond de points par jour (journée à l'heure du Maroc)
- Un même achat envoyé deux fois (réseau coupé, double clic) n'est compté qu'une fois ; deux scans simultanés de la même carte passent un par un
- Client inscrit dans un autre commerce : sa carte est créée au premier achat, avec le bonus de bienvenue
- Annulation d'une erreur du jour par le patron seulement ; le serveur peut refaire tout de suite la bonne saisie ; refusée si le client a déjà dépensé ces points
- Opérations du jour : le patron voit tout, le serveur voit les siennes
- API : `GET /api/moi/qr`, `POST /api/mouvements/gain`, `POST /api/mouvements/{id}/annuler`, `GET /api/mouvements/jour`

## Semaine 2 (comptes)

- Inscription du client en scannant le QR du comptoir : numéro marocain, prénom, choix SMS ou WhatsApp, case d'accord marketing non cochée par défaut (loi 09-08), code à 6 chiffres
- Le compte, la carte chez ce commerce et le bonus de bienvenue sont créés en une fois ; le bonus n'est jamais donné deux fois
- Codes : jamais stockés en clair, valables 10 minutes, usage unique, 5 essais puis blocage 15 minutes, 1 envoi par minute et 5 par heure (coût des SMS)
- Employés : connexion par PIN (unique dans le commerce), rôles patron et serveur selon le tableau du document d'étude, 5 PIN faux bloquent 15 minutes
- Sessions côté serveur (cookie httpOnly), déconnexion de l'appareil et déconnexion à distance d'un employé ; accès coupé dès qu'un employé est désactivé ou un commerce suspendu
- Pages : inscription sur `/fr/c/<commerce>`, « Mes cartes » sur `/fr/moi`, espace commerçant sur `/fr/commercant`
- API : `POST /api/auth/code`, `POST /api/auth/verifier`, `GET /api/moi/cartes`, `POST /api/employes/connexion`, `POST /api/deconnexion`
- Envoi des codes : fournisseur « console » (code dans les logs) en attendant le choix d'un fournisseur SMS / WhatsApp Business

## Semaine 1 (fondations)

- Next.js 16 (application web installable, sans store) + PostgreSQL 16 + Drizzle ORM
- Les 11 tables du document d'étude, avec le registre des points protégé par la base elle-même :
  - le registre `mouvements` est en ajout seul (modification, suppression et vidage refusés)
  - le solde de chaque carte est recalculé automatiquement à chaque mouvement et ne peut pas être modifié à la main
  - un solde ne peut jamais devenir négatif : deux échanges simultanés ne peuvent pas dépenser les mêmes points
  - un même achat n'est jamais compté deux fois (clé unique)
  - une annulation doit inverser exactement le mouvement visé, une seule fois, sur la même carte
- Français et arabe (écriture de droite à gauche), langue choisie selon le téléphone
- Page publique d'un commerce (celle qu'ouvrira le QR du comptoir) : `/fr/c/cafe-atlas`
- `GET /api/sante` : l'appli et la base répondent, et les soldes sont cohérents
- Données de démo : Café Atlas (Casablanca, Maârif), catalogue de l'étude, un patron, un serveur, une cliente
- 25 tests automatiques, Docker et docker-compose pour le serveur de test, CI GitHub Actions

Les choix s'appuient sur des systèmes existants : voir [docs/references.md](docs/references.md).

## Règles de points

Le patron règle les points par dirham (0,1 à 10), l'achat minimum, le bonus de bienvenue et l'attente entre deux achats (1 minute au moins). Elles valent pour la suite : les points déjà gagnés et le prix des récompenses ne bougent pas. Le plafond de points par jour suit le taux. API : `GET/PUT /api/regles`.

## Équipe du commerce

Le patron ajoute un serveur avec son PIN ou le retire (ses appareils sont alors déconnectés, l'historique reste). API : `GET/POST /api/employes`, `POST /api/employes/{id}/retirer`.

## Essayer avec de faux clients

Dans le navigateur, sans rien installer : **Code > Codespaces > Create codespace** sur GitHub. Après quelques minutes, le port 3000 « Welfa » s'ouvre ; aller sur `/fr/essai`. Le client et la caisse sont côte à côte, et le bouton « Montrer à la caisse » remplace la caméra.

En local, avec une base vide : `DATABASE_URL=… npm run essai`, puis http://localhost:3000/fr/essai

- 2 commerces, 41 faux clients, 60 jours d'achats et de récompenses, 2 offres et un cas suspect dans la console `/fr/admin` (abdo / `essai-welfa-2027`)
- Un commerce créé dans la console pendant l'essai apparaît sur la page d'essai : ouvrir sa caisse, inscrire son premier client
- Un seul changement de règle : 1 minute entre deux achats au lieu de 10
- `MODE_ESSAI=1` affiche les codes de connexion à l'écran : **jamais sur un serveur avec de vrais clients**. Il reste éteint si un vrai fournisseur de codes est configuré, et le script des faux clients refuse une base qui contient d'autres numéros que `06 00 00 00 xx`

## Lancer en local

Prérequis : Node.js 22 et PostgreSQL 16.

```bash
cp .env.example .env            # puis renseigner DATABASE_URL
npm ci --legacy-peer-deps
npm run db:migrer               # crée les tables et les protections
npm run db:demo                 # ajoute le Café Atlas de démonstration
npm run dev                     # http://localhost:3000
```

Tests (base dédiée, recréée à chaque lancement) :

```bash
createdb fidelite_test
TEST_DATABASE_URL=postgres://postgres@localhost:5432/fidelite_test npm test
```

## Serveur de test (VPS)

```bash
# .env à côté du docker-compose.yml
POSTGRES_PASSWORD=<mot de passe long>
QR_SECRET=<32 caractères aléatoires ou plus>
AUTH_SECRET=<32 caractères aléatoires ou plus>

docker compose up -d --build    # base + migrations + démo + appli sur le port 3000

# Tâche de nuit (crontab du serveur, chaque nuit à 3 h) :
# 0 3 * * * cd /chemin/fidelite && docker compose run --rm migrer npm run taches:nuit
```

La base n'est pas exposée sur internet. Mettre un proxy HTTPS (Caddy ou Nginx) devant le port 3000.
Démo uniquement : PIN patron 1234, PIN serveur 5678.

## Organisation du code

```
drizzle/                 migrations SQL (0001_registre.sql = protections du registre)
scripts/                 migrer.mts, demo.mts, taches-nuit.mts, admin.mts, wallet-synchro.mts
src/db/schema.ts         les 11 tables
src/lib/                 calcul des points, PIN, numéro marocain
src/app/[lang]/          pages en français et en arabe
src/app/api/sante/       supervision
tests/                   tests du registre et de la logique
```

## Prochaines étapes (plan du document d'étude)

- Essayer la carte Apple Wallet sur un vrai iPhone avec iOS 27 (capture d'écran, puis lecture du code à la caisse)
- Essai : tests sur Android bon marché en 3G, relecture des textes arabes en darija par un Marocain, essai dans un vrai café
