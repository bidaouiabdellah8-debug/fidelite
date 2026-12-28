import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { emettreQrClient } from "../src/lib/qr";
import { crediterPoints, qrFixeDeLaCarte, type Employe } from "../src/services/points";
import {
  ErreurRecompense, annulerEchangeClient, cartesARappeler, demanderEchange, enregistrerRecompense, etatEchange,
  expirerEchanges, expirerPoints, validerEchange,
} from "../src/services/recompenses";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secretQr = "secret-qr-de-test-0123456789abcdefghijkl";
let horloge = new Date("2027-04-01T10:00:00Z");
const avancer = (min: number) => (horloge = new Date(horloge.getTime() + min * 60_000));
const ctx = () => ({ maintenant: horloge, secretQr });
let n = 0;

async function cafe(regles: Partial<typeof s.reglesPoints.$inferInsert> = {}) {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Oujda" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: 0, delaiEntreGainsMinutes: 0, ...regles });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [p, sv] = await db.insert(s.employes).values([
    { boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" },
    { boutiqueId: b.id, nom: "Serveur", role: "serveur", pinHash: "x" },
  ]).returning();
  const emp = (e: typeof p): Employe => ({ id: e.id, role: e.role, boutiqueId: b.id, commercantId: c.id });
  const [cafeOffert] = await db.insert(s.recompenses).values({ commercantId: c.id, nom: "Café offert", nomAr: "قهوة مجانية", prixPoints: 120 }).returning();
  return { c, patron: emp(p), serveur: emp(sv), cafeOffert };
}

/** Client avec `points` points chez ce café (par un achat). */
async function clientAvec(e: Employe, points: number) {
  const tel = `+2125${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;
  const [cl] = await db.insert(s.clients).values({ telephone: tel, prenom: "Yassine" }).returning();
  if (points > 0) {
    await crediterPoints(db, { employe: e, identification: { qr: emettreQrClient(secretQr, cl.id, horloge).contenu }, montantDh: points, cleUnique: randomUUID() }, ctx());
  } else {
    await db.insert(s.cartes).values({ clientId: cl.id, commercantId: e.commercantId });
  }
  const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.clientId, cl.id));
  return { cl, carte };
}

async function erreur(p: Promise<unknown>) {
  try { await p; } catch (e) { if (e instanceof ErreurRecompense) return e; throw e; }
  throw new Error("aurait dû échouer");
}
const solde = async (carteId: string) => (await db.select().from(s.cartes).where(eq(s.cartes.id, carteId)))[0].solde;

describe("échanger une récompense (exemple du doc : 156 points, café à 120)", () => {
  it("demande → QR 5 min, rien retiré ; scan du serveur → points retirés, « Servir : Café offert »", async () => {
    const { serveur, cafeOffert } = await cafe({ plafondTicketDh: "500" });
    const { cl, carte } = await clientAvec(serveur, 156);
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    expect(d.qr).toMatch(/^E1\./);
    expect(await solde(carte.id)).toBe(156);
    const v = await validerEchange(db, { employe: serveur, qr: d.qr }, ctx());
    expect(v).toMatchObject({ recompense: { nom: "Café offert" }, points: 120, solde: 36 });
    expect((await etatEchange(db, { clientId: cl.id, echangeId: d.echangeId }, horloge)).statut).toBe("valide");
  });

  it("le même QR ne sert qu'une fois, même scanné par deux serveurs en même temps", async () => {
    const { serveur, patron, cafeOffert } = await cafe();
    const { cl, carte } = await clientAvec(serveur, 300);
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    const r = await Promise.allSettled([
      validerEchange(db, { employe: serveur, qr: d.qr }, ctx()),
      validerEchange(db, { employe: patron, qr: d.qr }, ctx()),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await solde(carte.id)).toBe(180);
    expect((await erreur(validerEchange(db, { employe: serveur, qr: d.qr }, ctx()))).code).toBe("deja_servi");
  });

  it("sans scan dans les 5 minutes, l'échange expire et rien n'est retiré", async () => {
    const { serveur, cafeOffert } = await cafe();
    const { cl, carte } = await clientAvec(serveur, 130);
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    avancer(6);
    expect((await erreur(validerEchange(db, { employe: serveur, qr: d.qr }, ctx()))).code).toBe("echange_expire");
    expect(await expirerEchanges(db, horloge)).toBeGreaterThanOrEqual(1);
    expect((await etatEchange(db, { clientId: cl.id, echangeId: d.echangeId }, horloge)).statut).toBe("expire");
    expect(await solde(carte.id)).toBe(130);
  });

  it("deux demandes de suite : seule la dernière reste valable (pas de double dépense)", async () => {
    const { serveur, cafeOffert } = await cafe();
    const { cl, carte } = await clientAvec(serveur, 150);
    const d1 = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    const d2 = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    expect((await erreur(validerEchange(db, { employe: serveur, qr: d1.qr }, ctx()))).code).toBe("echange_annule");
    await validerEchange(db, { employe: serveur, qr: d2.qr }, ctx());
    expect(await solde(carte.id)).toBe(30);
  });

  it("points dépensés entre la demande et le scan : refus, solde jamais négatif", async () => {
    const { serveur, cafeOffert } = await cafe();
    const { cl, carte } = await clientAvec(serveur, 130);
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: -100, cleUnique: randomUUID() });
    expect((await erreur(validerEchange(db, { employe: serveur, qr: d.qr }, ctx()))).code).toBe("solde_insuffisant");
    expect(await solde(carte.id)).toBe(30);
  });

  it("refusé : solde insuffisant, récompense inactive, autre commerce, QR falsifié, QR client ou code fixe", async () => {
    const a = await cafe(); const b = await cafe();
    const { cl, carte } = await clientAvec(a.serveur, 100);
    expect(await erreur(demanderEchange(db, { clientId: cl.id, recompenseId: a.cafeOffert.id }, ctx()))).toMatchObject({ code: "solde_insuffisant", details: { manque: 20 } });
    // Un autre QR (émis 30 s plus tôt) : chaque QR signé ne rapporte qu'une fois.
    await crediterPoints(db, { employe: a.serveur, identification: { qr: emettreQrClient(secretQr, cl.id, new Date(horloge.getTime() - 30_000)).contenu }, montantDh: 50, cleUnique: randomUUID() }, ctx());
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: a.cafeOffert.id }, ctx());
    expect((await erreur(validerEchange(db, { employe: b.serveur, qr: d.qr }, ctx()))).code).toBe("autre_commerce");
    expect((await erreur(validerEchange(db, { employe: a.serveur, qr: d.qr.slice(0, -2) + "xx" }, ctx()))).code).toBe("qr_invalide");
    expect((await erreur(validerEchange(db, { employe: a.serveur, qr: emettreQrClient(secretQr, cl.id, horloge).contenu }, ctx()))).code).toBe("pas_un_qr_echange");
    const fixe = await qrFixeDeLaCarte(db, { clientId: cl.id, carteId: carte.id });
    expect((await erreur(validerEchange(db, { employe: a.serveur, qr: fixe }, ctx()))).code).toBe("pas_un_qr_echange");
    await db.update(s.recompenses).set({ actif: false }).where(eq(s.recompenses.id, a.cafeOffert.id));
    expect((await erreur(demanderEchange(db, { clientId: cl.id, recompenseId: a.cafeOffert.id }, ctx()))).code).toBe("recompense_introuvable");
  });

  it("le client peut annuler sa demande ; le stock limité est respecté", async () => {
    const { serveur, patron } = await cafe();
    const r = await enregistrerRecompense(db, { employe: patron, nom: "Mug du café", prixPoints: 50, stock: 1 });
    const { cl: c1 } = await clientAvec(serveur, 100);
    const { cl: c2 } = await clientAvec(serveur, 100);
    const d1 = await demanderEchange(db, { clientId: c1.id, recompenseId: r.id }, ctx());
    await annulerEchangeClient(db, { clientId: c1.id, echangeId: d1.echangeId });
    expect((await erreur(validerEchange(db, { employe: serveur, qr: d1.qr }, ctx()))).code).toBe("echange_annule");
    const d2 = await demanderEchange(db, { clientId: c2.id, recompenseId: r.id }, ctx());
    await validerEchange(db, { employe: serveur, qr: d2.qr }, ctx());
    expect((await erreur(demanderEchange(db, { clientId: c1.id, recompenseId: r.id }, ctx()))).code).toBe("rupture");
  });
});

describe("catalogue du patron", () => {
  it("le patron crée et modifie ; le serveur ne peut pas ; le prix d'un échange en attente reste figé", async () => {
    const { serveur, patron, cafeOffert } = await cafe();
    expect((await erreur(enregistrerRecompense(db, { employe: serveur, nom: "Jus", prixPoints: 100 }))).code).toBe("interdit");
    expect((await erreur(enregistrerRecompense(db, { employe: patron, nom: "Jus", prixPoints: 0 }))).code).toBe("recompense_invalide");
    const { cl, carte } = await clientAvec(serveur, 130);
    const d = await demanderEchange(db, { clientId: cl.id, recompenseId: cafeOffert.id }, ctx());
    await enregistrerRecompense(db, { employe: patron, id: cafeOffert.id, nom: "Café offert", prixPoints: 200 });
    await validerEchange(db, { employe: serveur, qr: d.qr }, ctx());
    expect(await solde(carte.id)).toBe(10);
  });
});

describe("expiration des points (tâche de nuit)", () => {
  it("après N mois sans visite, le solde expire ; une visite repousse l'échéance ; rappel 14 jours avant", async () => {
    const { serveur } = await cafe({ validiteMois: 6, rappelExpirationJours: 14 });
    horloge = new Date("2027-04-01T10:00:00Z");
    const { carte } = await clientAvec(serveur, 80);
    horloge = new Date("2027-09-20T03:00:00Z"); // 11 jours avant l'échéance du 1er octobre
    expect((await cartesARappeler(db, horloge)).map((r) => r.carte_id)).toContain(carte.id);
    expect(await expirerPoints(db, horloge)).toBe(0);
    horloge = new Date("2027-10-02T03:00:00Z");
    expect(await expirerPoints(db, horloge)).toBeGreaterThanOrEqual(1);
    expect(await solde(carte.id)).toBe(0);
    // Rejouer la tâche la même nuit ne retire rien de plus.
    await expirerPoints(db, horloge);
    const exp = await db.select().from(s.mouvements).where(eq(s.mouvements.carteId, carte.id));
    expect(exp.filter((m) => m.type === "expiration")).toHaveLength(1);
  });

  it("un client qui revient garde ses points", async () => {
    const { serveur } = await cafe({ validiteMois: 6 });
    horloge = new Date("2027-04-01T10:00:00Z");
    const { cl, carte } = await clientAvec(serveur, 50);
    horloge = new Date("2027-08-01T10:00:00Z");
    await crediterPoints(db, { employe: serveur, identification: { qr: emettreQrClient(secretQr, cl.id, horloge).contenu }, montantDh: 10, cleUnique: randomUUID() }, ctx());
    horloge = new Date("2027-10-15T03:00:00Z");
    await expirerPoints(db, horloge);
    expect(await solde(carte.id)).toBe(60);
  });
});
