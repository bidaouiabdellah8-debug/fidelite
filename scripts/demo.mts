/**
 * Données de démonstration : le « Café Atlas » (Casablanca, Maârif) avec le
 * catalogue de l'étude (café 120 pts, jus 150 pts, petit-déjeuner 300 pts),
 * un patron, un serveur, et une cliente avec bonus de bienvenue + un achat.
 * Rejouable sans doublon (les clés uniques bloquent la répétition).
 */
import "dotenv/config";
import { eq } from "drizzle-orm";
import { creerDb, schema as s } from "../src/db/index.ts";
import { hacherPin } from "../src/lib/pin.ts";
import { calculerPoints } from "../src/lib/points.ts";

const { db, pool } = creerDb();

const existant = await db.query.commercants.findFirst({ where: eq(s.commercants.slug, "cafe-atlas") });
if (existant) {
  console.log("Démo déjà présente.");
  await pool.end();
  process.exit(0);
}

await db.transaction(async (tx) => {
  const [cafe] = await tx.insert(s.commercants).values({
    nom: "Café Atlas", slug: "cafe-atlas", ville: "Casablanca", quartier: "Maârif",
    type: "cafe", formule: "decouverte", statut: "essai",
  }).returning();

  const [boutique] = await tx.insert(s.boutiques).values({
    commercantId: cafe.id, nom: "Café Atlas Maârif", adresse: "Bd Al Massira, Casablanca",
  }).returning();

  const [patron, serveur] = await tx.insert(s.employes).values([
    { boutiqueId: boutique.id, nom: "Youssef (patron)", role: "patron", pinHash: hacherPin("1234") },
    { boutiqueId: boutique.id, nom: "Karim (serveur)", role: "serveur", pinHash: hacherPin("5678") },
  ]).returning();
  void patron;

  const [regles] = await tx.insert(s.reglesPoints).values({ commercantId: cafe.id }).returning();

  await tx.insert(s.recompenses).values([
    { commercantId: cafe.id, nom: "Café offert", nomAr: "قهوة مجانية", prixPoints: 120 },
    { commercantId: cafe.id, nom: "Jus ou thé offert", nomAr: "عصير أو أتاي مجاني", prixPoints: 150 },
    { commercantId: cafe.id, nom: "Petit-déjeuner offert", nomAr: "فطور مجاني", prixPoints: 300 },
  ]);

  await tx.insert(s.abonnements).values({
    commercantId: cafe.id, formule: "decouverte", debut: new Date().toISOString().slice(0, 10),
    montantDh: "0", statutPaiement: "gratuit",
  });

  const [cliente] = await tx.insert(s.clients).values({
    telephone: "+212600000001", prenom: "Salma", langue: "fr",
    accordMarketing: true, accordMarketingLe: new Date(), telephoneVerifieLe: new Date(),
  }).returning();

  const [carte] = await tx.insert(s.cartes).values({ clientId: cliente.id, commercantId: cafe.id }).returning();

  await tx.insert(s.mouvements).values({
    carteId: carte.id, type: "bonus", points: regles.bonusBienvenue,
    boutiqueId: boutique.id, cleUnique: `demo-bienvenue-${carte.id}`, note: "Bonus de bienvenue",
  });

  const calcul = calculerPoints(36, {
    mode: regles.mode, pointsParDirham: Number(regles.pointsParDirham), pointsParVisite: regles.pointsParVisite,
    minimumAchatDh: Number(regles.minimumAchatDh), plafondTicketDh: Number(regles.plafondTicketDh),
  });
  if (!calcul.ok) throw new Error(calcul.raison);
  await tx.insert(s.mouvements).values({
    carteId: carte.id, type: "gain", points: calcul.points, montantDh: "36",
    employeId: serveur.id, boutiqueId: boutique.id, cleUnique: `demo-achat-1-${carte.id}`,
  });

  await tx.insert(s.journal).values({ acteur: "systeme", action: "demo.creee", cible: `commercant:${cafe.id}` });
});

const [carte] = await db.select().from(s.cartes);
console.log(`Démo créée : Café Atlas, cliente Salma, solde ${carte.solde} points (20 bienvenue + 36).`);
console.log("PIN patron 1234, PIN serveur 5678 (démo uniquement).");
await pool.end();
