# Fidélité : programme de points pour cafés et commerces de quartier (Maroc)

Le client gagne des points à chaque achat et les échange contre des produits offerts choisis par le commerçant.
Le plan complet est dans le document d'étude « Système de fidélité à points » (5 décembre 2026).

## État : semaine 1 (fondations) terminée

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

docker compose up -d --build    # base + migrations + démo + appli sur le port 3000
```

La base n'est pas exposée sur internet. Mettre un proxy HTTPS (Caddy ou Nginx) devant le port 3000.
Démo uniquement : PIN patron 1234, PIN serveur 5678.

## Organisation du code

```
drizzle/                 migrations SQL (0001_registre.sql = protections du registre)
scripts/                 migrer.mts, demo.mts
src/db/schema.ts         les 11 tables
src/lib/                 calcul des points, PIN, numéro marocain
src/app/[lang]/          pages en français et en arabe
src/app/api/sante/       supervision
tests/                   tests du registre et de la logique
```

## Prochaines étapes (plan du document d'étude)

- Semaine 2 : comptes (inscription client par code SMS ou WhatsApp, connexion employé par PIN, rôles)
- Semaines 3-4 : points (QR signé, scan + montant, plafonds, délai entre gains, annulation)
- Semaine 5 : récompenses (échange par QR à usage unique, expiration automatique)
- Semaine 6 : tableaux de bord et alertes de fraude
- Semaines 7-8 : tests sur Android bon marché en 3G, textes en darija, essai dans un vrai café
