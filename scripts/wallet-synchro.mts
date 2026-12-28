/**
 * Synchronisation Google Wallet (à lancer toutes les 5 minutes avec cron) :
 * soldes, offres et positions des boutiques, puis notification des nouvelles offres.
 * Ne fait rien si Google Wallet n'est pas configuré.
 */
import "dotenv/config";
import { creerDb } from "../src/db/index.ts";
import { clientWallet, configWallet, jetonAcces } from "../src/lib/google-wallet.ts";
import { synchroniserWallet } from "../src/services/wallet.ts";

const config = configWallet();
if (!config) {
  console.log("Google Wallet non configuré (GOOGLE_WALLET_ISSUER_ID, GOOGLE_WALLET_COMPTE_SERVICE, APP_URL) : rien à faire.");
  process.exit(0);
}
const { db, pool } = creerDb();
const maintenant = new Date();
const bilan = await synchroniserWallet(db, config, clientWallet(await jetonAcces(config, maintenant)), { maintenant });
console.log(`Classes : ${bilan.classes} · cartes : ${bilan.cartes} · notifications : ${bilan.notifications} · pas encore ajoutées : ${bilan.absentes}`);
await pool.end();
