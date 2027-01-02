#!/usr/bin/env bash
# Lance Welfa avec de faux clients : `npm run essai` ou `PORT=3005 npm run essai` (il faut DATABASE_URL, base vide ou déjà d'essai).
set -euo pipefail
cd "$(dirname "$0")/.."
export PORT="${PORT:-3000}"
LOCAL="http://localhost:$PORT"
# Dans Codespaces, l'adresse à ouvrir est celle du relais de GitHub.
ADRESSE="$LOCAL/fr/essai"
if [ -n "${CODESPACE_NAME:-}" ]; then
  ADRESSE="https://$CODESPACE_NAME-$PORT.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}/fr/essai"
fi
export MODE_ESSAI=1 CODE_FOURNISSEUR=console AUTORISER_CODES_CONSOLE=1 NEXT_TELEMETRY_DISABLED=1
# Secrets tirés au hasard à chaque lancement : rien à configurer, rien à garder.
secret() { node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))'; }
export QR_SECRET="$(secret)" AUTH_SECRET="$(secret)"

if curl -sf -o /dev/null "$LOCAL/api/sante"; then
  echo "Welfa tourne déjà : $ADRESSE"; exit 0
fi
# Écoute en IPv6 et en IPv4 quand c'est possible : le relais de Codespaces peut utiliser l'un ou l'autre.
export HOSTNAME="$(node -e 'const s=require("net").createServer();s.on("error",()=>console.log("0.0.0.0"));s.listen(0,"::",()=>{console.log("::");s.close()})')"
# Le port répond tout de suite, même pendant la préparation.
node scripts/attente.mjs & ATTENTE=$!
trap 'kill $ATTENTE 2>/dev/null || true' EXIT
echo "Préparation de Welfa…"
npm run --silent db:migrer
npm run --silent db:demo
npm run --silent db:essai
ADMIN_MOT_DE_PASSE='essai-welfa-2027' npm run --silent admin:creer -- abdo "Abdo"
npm run --silent taches:nuit
# Reconstruire si le code a changé depuis la dernière construction (après un git checkout, par exemple).
COMMIT="$(git rev-parse HEAD 2>/dev/null || echo inconnu)"
if [ ! -f .next/BUILD_ID ] || [ "$(cat .next/commit-essai 2>/dev/null)" != "$COMMIT" ]; then
  echo "Construction de l'application (environ une minute)…"
  npm run build
  echo "$COMMIT" > .next/commit-essai
fi
# Construction « standalone » (next.config.ts) : les fichiers statiques se copient à côté du serveur.
cp -r .next/static .next/standalone/.next/
cp -r public .next/standalone/
kill $ATTENTE; wait $ATTENTE 2>/dev/null || true
trap - EXIT
# Le message vient seulement quand l'application répond vraiment.
(for _ in $(seq 60); do
  if curl -sf -o /dev/null "$LOCAL/api/sante"; then
    printf '\nWelfa est prêt. Ouvrez : %s\n\n' "$ADRESSE"; exit 0
  fi
  sleep 0.5
done; printf '\nWelfa ne répond pas : envoyez une capture de ce terminal.\n\n') &
exec node .next/standalone/server.js
