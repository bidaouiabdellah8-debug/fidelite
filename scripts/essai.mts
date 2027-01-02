/**
 * Faux clients pour essayer Welfa : complète la démo (`npm run db:demo`) avec une
 * boulangerie, 40 faux clients, 60 jours d'achats et de récompenses, des offres et
 * un cas suspect pour les alertes de fraude. Ne s'exécute qu'avec MODE_ESSAI=1 et
 * refuse une base qui contient un client hors des faux numéros 06 00 00 00 xx.
 */
import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { creerDb, schema as s } from "../src/db/index.ts";
import { modeEssai } from "../src/lib/essai.ts";
import { hacherPin } from "../src/lib/pin.ts";

if (!modeEssai()) {
  console.error("Refusé : ce script crée de faux clients, il faut MODE_ESSAI=1.");
  process.exit(1);
}
const { db, pool } = creerDb();
const fin = async (message: string, code = 0) => { console.log(message); await pool.end(); process.exit(code); };

if (await db.query.commercants.findFirst({ where: eq(s.commercants.slug, "boulangerie-nour") })) await fin("Faux clients déjà présents.");
const atlas = await db.query.commercants.findFirst({ where: eq(s.commercants.slug, "cafe-atlas") });
if (!atlas) await fin("Lancez d'abord npm run db:demo.", 1);
const [{ vrais }] = await db.select({ vrais: sql<number>`count(*)::int` }).from(s.clients).where(sql`${s.clients.telephone} NOT LIKE '+2126000000%'`);
if (vrais > 0) await fin("Refusé : la base contient d'autres clients que les faux.", 1);

// Hasard reproductible : les mêmes faux clients à chaque fois.
let graine = 2027;
const hasard = () => { graine = (graine * 48271) % 2147483647; return graine / 2147483647; };
const entre = (a: number, b: number) => a + Math.floor(hasard() * (b - a + 1));
const maintenant = Date.now();
const JOUR = 86_400_000;
/** Un moment entre 8 h et 20 h, il y a `jours` jours (le Maroc est à l'heure GMT). */
const moment = (jours: number) => {
  const d = new Date(maintenant - jours * JOUR);
  d.setUTCHours(entre(8, 19), entre(0, 59), entre(0, 59), 0);
  return d;
};

type Ligne = typeof s.mouvements.$inferInsert & { creeLe: Date };

await db.transaction(async (tx) => {
  const [nour] = await tx.insert(s.commercants).values({
    nom: "Boulangerie Nour", slug: "boulangerie-nour", ville: "Casablanca", quartier: "Maârif",
    type: "boulangerie", formule: "decouverte", statut: "essai", couleur: "terre",
  }).returning();
  const [bNour] = await tx.insert(s.boutiques).values({ commercantId: nour.id, nom: "Boulangerie Nour", adresse: "Adresse inventée, Casablanca" }).returning();
  const eNour = await tx.insert(s.employes).values({ boutiqueId: bNour.id, nom: "Samira (patronne)", role: "patron", pinHash: hacherPin("1234") }).returning();
  await tx.insert(s.reglesPoints).values({ commercantId: nour.id });
  const rNour = await tx.insert(s.recompenses).values([
    { commercantId: nour.id, nom: "Croissant offert", nomAr: "كرواسون مجاني", prixPoints: 80 },
    { commercantId: nour.id, nom: "Gâteau offert", nomAr: "حلوى مجانية", prixPoints: 200 },
  ]).returning();
  // Une minute entre deux achats au lieu de dix, pour ne pas attendre pendant l'essai.
  await tx.update(s.reglesPoints).set({ delaiEntreGainsMinutes: 1 });

  const bAtlas = (await tx.query.boutiques.findFirst({ where: eq(s.boutiques.commercantId, atlas!.id) }))!;
  const eAtlas = await tx.select().from(s.employes).where(eq(s.employes.boutiqueId, bAtlas.id));
  const rAtlas = await tx.select().from(s.recompenses).where(eq(s.recompenses.commercantId, atlas!.id));
  const lieux = {
    atlas: { commerce: atlas!.id, boutique: bAtlas.id, employes: eAtlas, recompenses: rAtlas },
    nour: { commerce: nour.id, boutique: bNour.id, employes: eNour, recompenses: rNour },
  };

  let achat = 0;
  const lignes: Ligne[] = [];
  const nouveauClient = async (n: number, prenom: string, inscritIlYa: number, langue: "fr" | "ar" = "fr") => {
    const le = moment(inscritIlYa);
    const [c] = await tx.insert(s.clients).values({
      telephone: `+2126000000${String(n).padStart(2, "0")}`, prenom, langue, inscritLe: le, telephoneVerifieLe: le,
    }).returning();
    return { id: c.id, le };
  };
  const nouvelleCarte = async (client: { id: string; le: Date }, lieu: keyof typeof lieux, accordOffres: boolean) => {
    const l = lieux[lieu];
    const [carte] = await tx.insert(s.cartes).values({
      clientId: client.id, commercantId: l.commerce, creeLe: client.le, accordOffres, accordOffresLe: accordOffres ? client.le : null,
    }).returning();
    lignes.push({ carteId: carte.id, type: "bonus", points: 20, cleUnique: `bienvenue-${carte.id}`, note: "Bonus de bienvenue", creeLe: client.le });
    return {
      id: carte.id,
      gain(montant: number, creeLe: Date) {
        lignes.push({
          carteId: carte.id, type: "gain", points: montant, montantDh: String(montant), creeLe, boutiqueId: l.boutique,
          employeId: l.employes[entre(0, l.employes.length - 1)].id, cleUnique: `essai-achat-${++achat}`,
        });
      },
      async echange(r: typeof rAtlas[number], creeLe: Date) {
        const employeId = l.employes[entre(0, l.employes.length - 1)].id;
        const [e] = await tx.insert(s.echanges).values({
          carteId: carte.id, recompenseId: r.id, prixPoints: r.prixPoints, statut: "valide", creeLe,
          expireLe: new Date(creeLe.getTime() + 300_000), valideLe: creeLe, valideParEmployeId: employeId,
        }).returning();
        lignes.push({
          carteId: carte.id, type: "echange", points: -r.prixPoints, echangeId: e.id, creeLe,
          employeId, boutiqueId: l.boutique, cleUnique: `echange-${e.id}`,
        });
      },
    };
  };

  // Les clients de la page d'essai : des soldes choisis (20 points de bienvenue compris).
  const omar = await nouvelleCarte(await nouveauClient(2, "Omar", 30), "atlas", true);
  [[24, 20], [36, 12], [30, 4]].forEach(([dh, j]) => omar.gain(dh, moment(j)));
  const amine = await nouvelleCarte(await nouveauClient(3, "Amine", 40), "atlas", true);
  [[45, 30], [40, 15], [30, 3]].forEach(([dh, j]) => amine.gain(dh, moment(j)));
  const khadija = await nouvelleCarte(await nouveauClient(4, "Khadija", 55), "atlas", true);
  [[80, 45], [70, 31], [90, 17], [60, 2]].forEach(([dh, j]) => khadija.gain(dh, moment(j)));
  const nadia = await nouveauClient(5, "Nadia", 35, "ar");
  const nadiaCafe = await nouvelleCarte(nadia, "atlas", true);
  [[28, 21], [35, 6]].forEach(([dh, j]) => nadiaCafe.gain(dh, moment(j)));
  const nadiaPain = await nouvelleCarte(nadia, "nour", true);
  [[30, 18], [40, 5]].forEach(([dh, j]) => nadiaPain.gain(dh, moment(j)));

  // La foule : des habitués, des occasionnels, des clients venus une seule fois.
  const prenoms = ["Yassine", "Imane", "Hamza", "Sara", "Mehdi", "Zineb", "Rachid", "Houda", "Anas", "Meryem", "Ayoub", "Fatima", "Bilal", "Ghita", "Said", "Loubna", "Reda", "Asmae", "Tarik", "Hajar", "Nabil", "Siham", "Ilyas", "Kenza", "Mourad", "Wafae", "Adil", "Rim", "Hicham", "Latifa", "Othmane", "Dounia", "Jamal", "Safae", "Walid"];
  for (const [i, prenom] of prenoms.entries()) {
    const debut = entre(3, 60);
    const client = await nouveauClient(i + 6, prenom, debut);
    const lieu = i % 4 === 3 ? "nour" : "atlas";
    const carte = await nouvelleCarte(client, lieu, hasard() < 0.6);
    const pause = [2, 5, 9, 99][entre(0, 3)];
    let solde = 20;
    for (let j = debut - 1; j >= 1; j -= entre(1, pause)) {
      const le = moment(j);
      const dh = lieu === "nour" ? entre(8, 45) : entre(12, 70);
      carte.gain(dh, le); solde += dh;
      const possible = lieux[lieu].recompenses.filter((r) => r.prixPoints <= solde);
      if (possible.length && hasard() < 0.6) {
        const r = possible[entre(0, possible.length - 1)];
        await carte.echange(r, new Date(le.getTime() + 60_000)); solde -= r.prixPoints;
      }
    }
  }

  // Cas suspect à trouver dans la console : 5 achats le même jour sur une carte.
  const suspect = await nouvelleCarte(await nouveauClient(41, "Client suspect", 10), "atlas", false);
  for (let i = 0; i < 5; i++) suspect.gain(90, new Date(new Date(maintenant - JOUR).setUTCHours(9 + 2 * i, 15, 0, 0)));

  lignes.sort((a, b) => a.creeLe.getTime() - b.creeLe.getTime());
  await tx.insert(s.mouvements).values(lignes);

  const dans = (jours: number) => new Date(maintenant + jours * JOUR);
  await tx.insert(s.offres).values([
    { commercantId: atlas!.id, titre: "2 cafés achetés, 1 msemen offert", titreAr: "شري 2 قهاوي وخود مسمنة مجانا", details: "Le matin, avant 11 h.", debutLe: new Date(maintenant), finLe: dans(14), creeParEmployeId: eAtlas.find((e) => e.role === "patron")!.id },
    { commercantId: nour.id, titre: "Pain complet à -20 % le soir", titreAr: "الخبز الكامل ناقص 20% فالعشية", debutLe: new Date(maintenant), finLe: dans(10), creeParEmployeId: eNour[0].id },
  ]);
  console.log(`Faux clients créés : 2 commerces, 41 clients, ${lignes.length} mouvements de points.`);
});
await pool.end();
