#!/usr/bin/env bash
# Lance Welfa avec de faux clients : `npm run essai` (il faut DATABASE_URL, base vide ou déjà d'essai).
set -euo pipefail
cd "$(dirname "$0")/.."
export MODE_ESSAI=1 CODE_FOURNISSEUR=console AUTORISER_CODES_CONSOLE=1 NEXT_TELEMETRY_DISABLED=1
# Secrets tirés au hasard à chaque lancement : rien à configurer, rien à garder.
secret() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
export QR_SECRET="$(secret)" AUTH_SECRET="$(secret)"

if curl -sf -o /dev/null http://localhost:3000/api/sante; then
  echo "Welfa tourne déjà : http://localhost:3000/fr/essai"; exit 0
fi
npm run --silent db:migrer
npm run --silent db:demo
npm run --silent db:essai
ADMIN_MOT_DE_PASSE='essai-welfa-2027' npm run --silent admin:creer -- abdo "Abdo"
npm run --silent taches:nuit
[ -f .next/BUILD_ID ] || npm run build
echo
echo "Welfa est prêt. Ouvrez : http://localhost:3000/fr/essai"
echo
# Construction « standalone » (next.config.ts) : les fichiers statiques se copient à côté du serveur.
cp -r .next/static .next/standalone/.next/
cp -r public .next/standalone/
PORT=3000 HOSTNAME=0.0.0.0 exec node .next/standalone/server.js
