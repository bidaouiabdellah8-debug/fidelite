/** Semaine 6 : statistiques du commerçant, alertes de fraude, console administrateur. */
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { hacherMotDePasse } from "../src/lib/pin";
import { ErreurAdmin, LIMITES_ADMIN, connecterAdmin, creerCommerce, lireJournal, listerCommerces, modifierCommerce, tableauDeBord } from "../src/services/admin";
import { detecterAlertes, listerAlertes, traiterAlerte } from "../src/services/alertes";
import { connecterEmploye, lireSession } from "../src/services/comptes";
import type { Employe } from "../src/services/points";
import { statistiquesCommerce } from "../src/services/statistiques";
import { cle, db, pool } from "./outils";

afterAll(() => pool.end());

const heure = (iso: string) => new Date(iso);

async function commerce() {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Fès" }).returning();
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [p, sv, sv2] = await db.insert(s.employes).values([
    { boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" },
    { boutiqueId: b.id, nom: "Yassine", role: "serveur", pinHash: "x" },
    { boutiqueId: b.id, nom: "Salma", role: "serveur", pinHash: "x" },
  ]).returning();
  const emp = (e: typeof p): Employe => ({ id: e.id, role: e.role, boutiqueId: b.id, commercantId: c.id });
  return { c, b, patron: emp(p), serveur: emp(sv), serveur2: emp(sv2) };
}

async function client(commercantId: string, creeLe = heure("2030-01-01T10:00:00Z")) {
  const [cl] = await db.insert(s.clients).values({ telephone: `+2126${Math.floor(1e7 + Math.random() * 9e7)}` }).returning();
  const [carte] = await db.insert(s.cartes).values({ clientId: cl.id, commercantId, creeLe }).returning();
  return { client: cl, carte };
}

async function gain(carteId: string, quand: string, p: { points?: number; employe?: Employe; montant?: string } = {}) {
  const [m] = await db.insert(s.mouvements).values({
    carteId, type: "gain", points: p.points ?? 10, montantDh: p.montant, employeId: p.employe?.id, boutiqueId: p.employe?.boutiqueId,
    cleUnique: cle(), creeLe: heure(quand),
  }).returning();
  return m;
}

const annuler = (m: { id: number; carteId: string; points: number }, quand: string) =>
  db.insert(s.mouvements).values({ carteId: m.carteId, type: "annulation", points: -m.points, annuleMouvementId: m.id, cleUnique: cle(), creeLe: heure(quand) });

async function echangeServi(carteId: string, commercantId: string, quand: string) {
  const [r] = await db.insert(s.recompenses).values({ commercantId, nom: "Café offert", prixPoints: 10 }).returning();
  await db.insert(s.echanges).values({
    carteId, recompenseId: r.id, prixPoints: 10, statut: "valide", expireLe: heure(quand), valideLe: heure(quand), creeLe: heure(quand),
  });
}

describe("statistiques du commerçant", () => {
  it("compte les clients, les visites, le taux de retour et ignore les gains annulés", async () => {
    const { c, patron, serveur } = await commerce();
    const a = await client(c.id, heure("2030-03-01T09:00:00Z"));
    const b = await client(c.id, heure("2030-03-08T09:00:00Z"));
    await client(c.id, heure("2029-01-01T09:00:00Z")); // inscrit il y a longtemps, pas venu

    await gain(a.carte.id, "2030-03-02T09:00:00Z", { employe: serveur, montant: "30" });
    await gain(a.carte.id, "2030-03-05T18:00:00Z", { employe: serveur, montant: "20" }); // a revient un autre jour
    await gain(b.carte.id, "2030-03-09T10:00:00Z", { employe: patron });
    const annule = await gain(b.carte.id, "2030-03-09T10:05:00Z", { employe: patron, points: 50 });
    await annuler(annule, "2030-03-09T10:06:00Z");
    await gain(a.carte.id, "2030-01-15T09:00:00Z", { employe: serveur }); // hors période
    await echangeServi(a.carte.id, c.id, "2030-03-06T12:00:00Z");

    const st = await statistiquesCommerce(db, patron, { jours: 30 }, { maintenant: heure("2030-03-10T20:00:00Z") });
    expect(st.clientsInscrits).toBe(3);
    expect(st.nouveauxClients).toBe(2);
    expect(st.clientsActifs).toBe(2);
    expect(st.clientsRevenus).toBe(1);
    expect(st.tauxRetour).toBe(50);
    expect(st.visites).toBe(3);
    expect(st.pointsDonnes).toBe(30); // le gain de 50 annulé n'est pas compté
    expect(st.chiffreDh).toBe(50);
    expect(st.recompensesServies).toBe(1);
    expect(st.recompenses).toEqual([{ nom: "Café offert", nomAr: null, servies: 1 }]);
    expect(st.parJour).toHaveLength(30);
    expect(st.parJour.at(-1)).toEqual({ jour: "2030-03-10", visites: 0, points: 0 });
    expect(st.parJour.find((j) => j.jour === "2030-03-09")).toEqual({ jour: "2030-03-09", visites: 1, points: 10 });
    expect(st.employes[0]).toMatchObject({ nom: "Yassine", gains: 2, points: 20 });
    expect(st.employes.find((e) => e.nom === "Patron")).toMatchObject({ gains: 1, points: 10 });
  });

  it("la journée suit l'heure du Maroc (un gain à 23 h 30 compte pour ce jour)", async () => {
    const { c, patron } = await commerce();
    const a = await client(c.id);
    await gain(a.carte.id, "2030-04-01T23:30:00Z");
    const st = await statistiquesCommerce(db, patron, { jours: 7 }, { maintenant: heure("2030-04-02T08:00:00Z") });
    expect(st.parJour.find((j) => j.jour === "2030-04-01")?.visites).toBe(1);
    expect(st.parJour.find((j) => j.jour === "2030-04-02")?.visites).toBe(0);
  });

  it("un serveur ne voit pas les statistiques", async () => {
    const { serveur } = await commerce();
    await expect(statistiquesCommerce(db, serveur, { jours: 7 }, { maintenant: new Date() })).rejects.toMatchObject({ code: "interdit" });
  });
});

describe("alertes de fraude", () => {
  const ouvertes = async () => listerAlertes(db, { traitees: false, limite: 500 });

  it("plus de 3 gains le même jour sur une carte, une seule alerte même si la détection repasse", async () => {
    const { c } = await commerce();
    const a = await client(c.id);
    for (const h of ["08", "11", "14", "17"]) await gain(a.carte.id, `2030-05-01T${h}:00:00Z`);
    const b = await client(c.id);
    for (const h of ["08", "11", "14"]) await gain(b.carte.id, `2030-05-01T${h}:00:00Z`); // 3 = permis
    const maintenant = heure("2030-05-02T03:00:00Z");
    expect(await detecterAlertes(db, { maintenant })).toBeGreaterThanOrEqual(1);
    await detecterAlertes(db, { maintenant });
    const liste = (await ouvertes()).filter((x) => x.type === "gains_repetes" && x.commerce === c.nom);
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ jour: "2030-05-01", telephone: a.client.telephone, details: { gains: 4 } });
  });

  it("gain entre minuit et 5 h", async () => {
    const { c, serveur } = await commerce();
    const a = await client(c.id);
    await gain(a.carte.id, "2030-06-01T02:40:00Z", { employe: serveur });
    await gain(a.carte.id, "2030-06-01T07:00:00Z", { employe: serveur });
    await detecterAlertes(db, { maintenant: heure("2030-06-01T12:00:00Z") });
    const liste = (await ouvertes()).filter((x) => x.type === "gain_nuit" && x.commerce === c.nom);
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ employe: "Yassine", details: { heure: "02:40" } });
  });

  it("employé qui donne 3 fois plus de points que ses collègues", async () => {
    const { c, patron, serveur, serveur2 } = await commerce();
    const cartes = await Promise.all(Array.from({ length: 12 }, () => client(c.id)));
    for (const [i, x] of cartes.entries()) {
      await gain(x.carte.id, `2030-07-0${1 + (i % 5)}T10:${String(i).padStart(2, "0")}:00Z`, { employe: serveur, points: 50 });
    }
    await gain(cartes[0].carte.id, "2030-07-02T12:00:00Z", { employe: serveur2, points: 100 });
    await gain(cartes[1].carte.id, "2030-07-03T12:00:00Z", { employe: patron, points: 100 });
    await detecterAlertes(db, { maintenant: heure("2030-07-06T03:00:00Z") });
    const liste = (await ouvertes()).filter((x) => x.type === "employe_genereux" && x.commerce === c.nom);
    expect(liste).toHaveLength(1);
    expect(liste[0]).toMatchObject({ employe: "Yassine", details: { points: 600, gains: 12, moyenneAutres: 100 } });
  });

  it("le même client échange dans 3 commerces en 24 h, puis l'administrateur classe l'alerte", async () => {
    const [x, y, z] = await Promise.all([commerce(), commerce(), commerce()]);
    const a = await client(x.c.id);
    const cartes = [a.carte, ...(await Promise.all([y, z].map(async (k) =>
      (await db.insert(s.cartes).values({ clientId: a.client.id, commercantId: k.c.id }).returning())[0])))];
    await echangeServi(cartes[0].id, x.c.id, "2030-08-01T09:00:00Z");
    await echangeServi(cartes[1].id, y.c.id, "2030-08-01T13:00:00Z");
    await echangeServi(cartes[2].id, z.c.id, "2030-08-01T18:00:00Z");
    await detecterAlertes(db, { maintenant: heure("2030-08-01T20:00:00Z") });
    const alerte = (await ouvertes()).find((k) => k.type === "echanges_multi_commerces" && k.telephone === a.client.telephone);
    expect(alerte?.details).toMatchObject({ commerces: 3, echanges: 3 });

    const [admin] = await db.insert(s.administrateurs).values({ identifiant: `t-${randomUUID().slice(0, 8)}`, nom: "Test", motDePasseHash: "x" }).returning();
    expect(await traiterAlerte(db, { alerteId: alerte!.id, administrateurId: admin.id, conclusion: "normal" }, { maintenant: new Date() })).not.toBeNull();
    expect(await traiterAlerte(db, { alerteId: alerte!.id, administrateurId: admin.id, conclusion: "fraude" }, { maintenant: new Date() })).toBeNull();
    expect((await ouvertes()).some((k) => k.id === alerte!.id)).toBe(false);
  });
});

describe("console administrateur", () => {
  const motDePasse = "un-long-mot-de-passe";
  async function admin() {
    const identifiant = `abdo-${randomUUID().slice(0, 8)}`;
    const [a] = await db.insert(s.administrateurs).values({ identifiant, nom: "Abdo", motDePasseHash: hacherMotDePasse(motDePasse) }).returning();
    return a;
  }

  it("refuse un mot de passe trop court à la création", () => {
    expect(() => hacherMotDePasse("court")).toThrow();
  });

  it("connexion, session admin, puis blocage après 5 erreurs", async () => {
    const a = await admin();
    const maintenant = new Date();
    const r = await connecterAdmin(db, { identifiant: a.identifiant.toUpperCase(), motDePasse }, { maintenant });
    const session = await lireSession(db, r.jeton, maintenant);
    expect(session).toMatchObject({ type: "admin", admin: { id: a.id, nom: "Abdo" } });

    for (let i = 0; i < LIMITES_ADMIN.echecsMax; i++) {
      await expect(connecterAdmin(db, { identifiant: a.identifiant, motDePasse: "faux" }, { maintenant })).rejects.toMatchObject({ code: "identifiants_incorrects" });
    }
    await expect(connecterAdmin(db, { identifiant: a.identifiant, motDePasse }, { maintenant })).rejects.toMatchObject({ code: "bloque" });
    // 16 minutes plus tard, c'est reparti.
    await expect(connecterAdmin(db, { identifiant: a.identifiant, motDePasse }, { maintenant: new Date(maintenant.getTime() + 16 * 60_000) })).resolves.toBeTruthy();
  });

  it("un compte inconnu ou désactivé ne se connecte pas", async () => {
    const a = await admin();
    await db.update(s.administrateurs).set({ actif: false }).where(eq(s.administrateurs.id, a.id));
    await expect(connecterAdmin(db, { identifiant: a.identifiant, motDePasse }, { maintenant: new Date() })).rejects.toBeInstanceOf(ErreurAdmin);
    await expect(connecterAdmin(db, { identifiant: "personne-ici", motDePasse }, { maintenant: new Date() })).rejects.toMatchObject({ code: "identifiants_incorrects" });
  });

  it("crée un commerce prêt à l'emploi : règles, boutique, patron qui se connecte avec son PIN", async () => {
    const a = await admin();
    const slug = `snack-${randomUUID().slice(0, 8)}`;
    const r = await creerCommerce(db, a.id, {
      nom: "Snack Zitoune", slug, ville: "Meknès", type: "snack", formule: "standard", telephone: "0612345678", patronNom: "Karim", patronPin: "4321",
    }, { maintenant: new Date() });
    expect(r.slug).toBe(slug);
    const c = await db.query.commercants.findFirst({ where: eq(s.commercants.id, r.id) });
    expect(c).toMatchObject({ formule: "standard", statut: "essai", telephoneContact: "+212612345678" });
    expect(await db.query.reglesPoints.findFirst({ where: eq(s.reglesPoints.commercantId, r.id) })).toBeTruthy();
    expect(await db.query.abonnements.findFirst({ where: eq(s.abonnements.commercantId, r.id) })).toMatchObject({ statutPaiement: "en_attente" });
    const connexion = await connecterEmploye(db, { commerceSlug: slug, pin: "4321" }, { maintenant: new Date() });
    expect(connexion.employe).toMatchObject({ nom: "Karim", role: "patron" });

    await expect(creerCommerce(db, a.id, { nom: "Autre", slug, ville: "Fès", patronNom: "Xavier", patronPin: "1111" }, { maintenant: new Date() }))
      .rejects.toMatchObject({ code: "slug_pris" });
    await expect(creerCommerce(db, a.id, { nom: "Autre", slug: "Pas Bon!", ville: "Fès", patronNom: "Xavier", patronPin: "1111" }, { maintenant: new Date() }))
      .rejects.toMatchObject({ code: "commerce_invalide", details: { champ: "slug" } });
    const journal = await lireJournal(db, { limite: 50 });
    expect(journal.some((l) => l.action === "commerce.cree" && l.cible === `commercant:${r.id}` && l.acteur === `admin:${a.id}`)).toBe(true);
  });

  it("suspendre ferme les caisses ouvertes ; changer de formule ouvre un nouvel abonnement", async () => {
    const a = await admin();
    const slug = `cafe-${randomUUID().slice(0, 8)}`;
    const { id } = await creerCommerce(db, a.id, { nom: "Café Test", slug, ville: "Tanger", patronNom: "Nadia", patronPin: "2468" }, { maintenant: new Date() });
    const { jeton } = await connecterEmploye(db, { commerceSlug: slug, pin: "2468" }, { maintenant: new Date() });
    expect(await lireSession(db, jeton, new Date())).not.toBeNull();

    await modifierCommerce(db, a.id, { commercantId: id, statut: "suspendu" }, { maintenant: new Date() });
    expect(await lireSession(db, jeton, new Date())).toBeNull();
    await expect(connecterEmploye(db, { commerceSlug: slug, pin: "2468" }, { maintenant: new Date() })).rejects.toMatchObject({ code: "commerce_introuvable" });

    await modifierCommerce(db, a.id, { commercantId: id, statut: "actif", formule: "pro" }, { maintenant: new Date() });
    const abonnements = await db.select().from(s.abonnements).where(eq(s.abonnements.commercantId, id));
    expect(abonnements.map((x) => x.formule).sort()).toEqual(["decouverte", "pro"]);
    await expect(connecterEmploye(db, { commerceSlug: slug, pin: "2468" }, { maintenant: new Date() })).resolves.toBeTruthy();

    const liste = await listerCommerces(db, new Date());
    expect(liste.find((x) => x.id === id)).toMatchObject({ statut: "actif", formule: "pro", clients: 0 });
    const t = await tableauDeBord(db, new Date());
    expect(t.commerces.actifs).toBeGreaterThanOrEqual(1);
    const modif = await db.select().from(s.journal).where(and(eq(s.journal.action, "commerce.modifie"), eq(s.journal.cible, `commercant:${id}`)));
    expect(modif[0].details).toMatchObject({ apres: { statut: "suspendu" }, sessionsFermees: 1 });
    await expect(modifierCommerce(db, a.id, { commercantId: randomUUID(), statut: "actif" }, { maintenant: new Date() })).rejects.toMatchObject({ code: "commerce_introuvable" });
  });
});
