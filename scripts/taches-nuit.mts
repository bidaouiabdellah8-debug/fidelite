/**
 * Tâches de nuit (à lancer chaque nuit, par exemple à 3 h, avec cron) :
 * - expire les échanges en attente dépassés ;
 * - retire les points des cartes sans visite depuis `validite_mois` ;
 * - cherche les cas de fraude possibles (alertes de la console /admin) ;
 * - liste les rappels à envoyer (l'envoi viendra avec le fournisseur SMS/WhatsApp).
 */
import "dotenv/config";
import { creerDb } from "../src/db/index.ts";
import { detecterAlertes } from "../src/services/alertes.ts";
import { cartesARappeler, expirerEchanges, expirerPoints } from "../src/services/recompenses.ts";

const { db, pool } = creerDb();
const maintenant = new Date();
const echanges = await expirerEchanges(db, maintenant);
const cartes = await expirerPoints(db, maintenant);
const rappels = await cartesARappeler(db, maintenant);
const alertes = await detecterAlertes(db, { maintenant });
console.log(`Échanges expirés : ${echanges} · cartes expirées : ${cartes} · rappels à envoyer : ${rappels.length} · nouvelles alertes : ${alertes}`);
await pool.end();
