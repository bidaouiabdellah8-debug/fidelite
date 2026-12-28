/**
 * Essai de la carte Google Wallet SANS serveur en ligne ni base de données.
 * Affiche un lien « Ajouter à Google Wallet » pour une carte d'exemple, à ouvrir
 * sur un téléphone Android connecté avec un compte autorisé dans la console
 * (administrateur, développeur ou compte de test : le compte émetteur est en
 * « mode démo » tant que Google n'a pas donné l'accès de publication).
 *
 *   GOOGLE_WALLET_ISSUER_ID=338800000… \
 *   GOOGLE_WALLET_FICHIER_CLE=/chemin/vers/compte-service.json \
 *   WALLET_LOGO_URL=https://…/logo.png \
 *   npm run wallet:essai
 *
 * Le fichier de clé reste sur cet ordinateur : il ne doit jamais être envoyé
 * par chat ni ajouté au dépôt.
 */
import { readFileSync } from "node:fs";
import { configWallet, lienAjout } from "../src/lib/google-wallet.ts";
import { nouveauQrFixe } from "../src/lib/qr.ts";

const fichier = process.env.GOOGLE_WALLET_FICHIER_CLE;
const config = configWallet({
  ...process.env,
  GOOGLE_WALLET_COMPTE_SERVICE: process.env.GOOGLE_WALLET_COMPTE_SERVICE ?? (fichier ? readFileSync(fichier, "utf8") : undefined),
  // Sans serveur, l'adresse de l'appli ne sert qu'au lien « Mes récompenses » de la carte.
  APP_URL: process.env.APP_URL ?? "https://example.com",
});
if (!config) {
  console.error("Il manque GOOGLE_WALLET_ISSUER_ID ou GOOGLE_WALLET_FICHIER_CLE (voir l'en-tête de ce fichier).");
  process.exit(1);
}
if (!config.urlLogo && !process.env.APP_URL) {
  console.error("Il manque WALLET_LOGO_URL : l'adresse publique (https) d'une image carrée du logo, que Google doit pouvoir télécharger.");
  process.exit(1);
}
const id = `essai-${Date.now()}`;
const url = lienAjout(config,
  { id, nom: "Café Atlas (essai)", positions: [{ latitude: 33.5899, longitude: -7.6327 }] },
  { id, commercantId: id, solde: 120, qrFixe: nouveauQrFixe(), prenom: "Essai", telephone: "+212600000000", offres: [] },
  new Date());
console.log("Ouvrez ce lien sur le téléphone Android (compte autorisé dans la console) :\n");
console.log(url);
