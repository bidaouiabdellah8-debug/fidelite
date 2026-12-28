/**
 * Crée (ou remet à neuf) un compte administrateur de la console /admin.
 *   ADMIN_MOT_DE_PASSE='au moins 12 caractères' npm run admin:creer -- abdo "Abdo"
 * Le mot de passe passe par une variable d'environnement pour ne pas rester
 * dans l'historique du terminal ; il n'est jamais stocké en clair.
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { creerDb } from "../src/db/index.ts";
import * as s from "../src/db/schema.ts";
import { hacherMotDePasse } from "../src/lib/pin.ts";

const [identifiantBrut, nom] = process.argv.slice(2);
const motDePasse = process.env.ADMIN_MOT_DE_PASSE ?? "";
const identifiant = identifiantBrut?.trim().toLowerCase();
if (!identifiant || !/^[a-z0-9._-]{3,40}$/.test(identifiant) || !nom) {
  console.error('Usage : ADMIN_MOT_DE_PASSE=… npm run admin:creer -- <identifiant> "<nom>"');
  process.exit(1);
}
const motDePasseHash = hacherMotDePasse(motDePasse);
const { db, pool } = creerDb();
const existant = await db.query.administrateurs.findFirst({ where: eq(s.administrateurs.identifiant, identifiant) });
if (existant) {
  await db.update(s.administrateurs).set({ nom, motDePasseHash, actif: true }).where(eq(s.administrateurs.id, existant.id));
  console.log(`Administrateur « ${identifiant} » mis à jour.`);
} else {
  await db.insert(s.administrateurs).values({ identifiant, nom, motDePasseHash });
  console.log(`Administrateur « ${identifiant} » créé.`);
}
await db.insert(s.journal).values({ acteur: "systeme", action: existant ? "admin.mot_de_passe_change" : "admin.cree", cible: `admin:${identifiant}` });
await pool.end();
