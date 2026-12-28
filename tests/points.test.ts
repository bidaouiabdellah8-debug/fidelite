import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { emettreQrClient, lireQrClient, QR_VALIDITE_SEC } from "../src/lib/qr";
import { ErreurPoints, annulerMouvement, crediterPoints, mouvementsDuJour, type Employe } from "../src/services/points";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secretQr = "secret-qr-de-test-0123456789abcdefghijkl";
// Le Maroc est revenu définitivement à l'heure GMT le 20 septembre 2026 :
// on se fie au fuseau « Africa/Casablanca » de la base, jamais à un décalage écrit en dur.
let horloge = new Date("2027-02-03T09:00:00Z");
const avancer = (min: number) => (horloge = new Date(horloge.getTime() + min * 60_000));
const ctx = () => ({ maintenant: horloge, secretQr });
const cle = () => randomUUID();

let n = 0;
async function cafe(regles: Partial<typeof s.reglesPoints.$inferInsert> = {}) {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Tanger" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: 0, ...regles });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [p, sv] = await db.insert(s.employes).values([
    { boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" },
    { boutiqueId: b.id, nom: "Serveur", role: "serveur", pinHash: "x" },
  ]).returning();
  const emp = (e: typeof p): Employe => ({ id: e.id, role: e.role, boutiqueId: b.id, commercantId: c.id });
  await db.insert(s.recompenses).values({ commercantId: c.id, nom: "Café offert", prixPoints: 120 });
  return { c, patron: emp(p), serveur: emp(sv) };
}
async function client() {
  const tel = `+2127${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;
  const [cl] = await db.insert(s.clients).values({ telephone: tel, prenom: "Nadia" }).returning();
  return cl;
}
async function erreur(p: Promise<unknown>) {
  try { await p; } catch (e) { if (e instanceof ErreurPoints) return e; throw e; }
  throw new Error("aurait dû échouer");
}
const qr = (clientId: string) => ({ qr: emettreQrClient(secretQr, clientId, horloge).contenu });

describe("QR personnel signé", () => {
  it("se lit pendant 2 minutes, puis expire", () => {
    const id = randomUUID();
    const { contenu } = emettreQrClient(secretQr, id, horloge);
    expect(lireQrClient(secretQr, contenu, horloge)).toEqual({ ok: true, clientId: id });
    expect(lireQrClient(secretQr, contenu, new Date(horloge.getTime() + (QR_VALIDITE_SEC + 1) * 1000))).toEqual({ ok: false, raison: "qr_expire" });
  });
  it("refuse un QR modifié ou signé avec un autre secret", () => {
    const { contenu } = emettreQrClient(secretQr, randomUUID(), horloge);
    const autreClient = contenu.replace(/F1\.(.)/, (_, c) => `F1.${c === "a" ? "b" : "a"}`);
    expect(lireQrClient(secretQr, autreClient, horloge)).toEqual({ ok: false, raison: "qr_invalide" });
    expect(lireQrClient("un-autre-secret-un-autre-secret-0000", contenu, horloge)).toEqual({ ok: false, raison: "qr_invalide" });
    expect(lireQrClient(secretQr, "n'importe quoi", horloge)).toEqual({ ok: false, raison: "qr_invalide" });
  });
});

describe("gagner des points", () => {
  it("le serveur scanne le QR et tape 36 DH : +36 points (exemple du doc)", async () => {
    const { serveur } = await cafe();
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: cle() }, ctx());
    expect(r).toMatchObject({ points: 36, solde: 36, rejoue: false, prochaine: { nom: "Café offert", manque: 84 } });
    const [m] = await db.select().from(s.mouvements).where(eq(s.mouvements.id, r.mouvementId));
    expect(m.employeId).toBe(serveur.id);
    expect(m.montantDh).toBe("36.00");
  });

  it("client sans smartphone : le serveur tape son numéro", async () => {
    const { serveur } = await cafe();
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: { telephone: `0${cl.telephone.slice(4)}` }, montantDh: 20, cleUnique: cle() }, ctx());
    expect(r.points).toBe(20);
  });

  it("client inscrit dans un autre café : sa carte est créée ici avec le bonus de bienvenue", async () => {
    const { serveur } = await cafe({ bonusBienvenue: 20 });
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 10, cleUnique: cle() }, ctx());
    expect(r.solde).toBe(30);
  });

  it("même clé envoyée deux fois (réseau coupé, double clic) : comptée une seule fois", async () => {
    const { serveur } = await cafe();
    const cl = await client();
    const k = cle();
    const [a, b] = await Promise.all([
      crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: k }, ctx()),
      crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: k }, ctx()),
    ]);
    expect(a.mouvementId).toBe(b.mouvementId);
    expect([a.rejoue, b.rejoue].filter(Boolean)).toHaveLength(1);
    const c = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: k }, ctx());
    expect(c).toMatchObject({ rejoue: true, solde: 36 });
  });

  it("refuse un deuxième gain en moins de 10 minutes (réglable)", async () => {
    const { serveur } = await cafe({ delaiEntreGainsMinutes: 10 });
    const cl = await client();
    await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx());
    avancer(4);
    const e = await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx()));
    expect(e.code).toBe("trop_rapproche");
    expect(e.details.attendreMin).toBe(6);
    avancer(7);
    await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx());
  });

  it("deux scans simultanés de deux serveurs ne passent pas tous les deux", async () => {
    const { serveur, patron } = await cafe({ delaiEntreGainsMinutes: 10 });
    const cl = await client();
    const r = await Promise.allSettled([
      crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx()),
      crediterPoints(db, { employe: patron, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx()),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });

  it("plafond de points par jour, remis à zéro à minuit heure du Maroc", async () => {
    const { serveur } = await cafe({ plafondPointsJour: 100, delaiEntreGainsMinutes: 0 });
    const cl = await client();
    horloge = new Date("2027-05-12T21:00:00Z"); // 21 h à Casablanca
    await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 80, cleUnique: cle() }, ctx());
    avancer(1); // nouveau QR : chaque QR signé ne rapporte qu'une fois
    const e = await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 30, cleUnique: cle() }, ctx()));
    expect(e).toMatchObject({ code: "plafond_jour", details: { restant: 20 } });
    horloge = new Date("2027-05-13T00:30:00Z"); // 0 h 30 le lendemain à Casablanca
    await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 30, cleUnique: cle() }, ctx());
  });

  it("montant sous le minimum ou au-dessus du plafond du ticket", async () => {
    const { serveur } = await cafe({ minimumAchatDh: "5", plafondTicketDh: "300" });
    const cl = await client();
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 3, cleUnique: cle() }, ctx()))).code).toBe("sous_minimum");
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 900, cleUnique: cle() }, ctx()))).code).toBe("au_dessus_plafond");
  });

  it("QR expiré, client inconnu, client bloqué, commerce suspendu", async () => {
    const { c, serveur } = await cafe();
    const cl = await client();
    const vieux = qr(cl.id);
    avancer(3);
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: vieux, montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("qr_expire");
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: { telephone: "0699999999" }, montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("client_inconnu");
    await db.update(s.clients).set({ bloque: true }).where(eq(s.clients.id, cl.id));
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("compte_bloque");
    await db.update(s.commercants).set({ statut: "suspendu" }).where(eq(s.commercants.id, c.id));
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("commerce_inactif");
  });
});

describe("annuler une erreur du jour", () => {
  it("le patron annule, le serveur refait aussitôt avec le bon montant", async () => {
    const { serveur, patron } = await cafe({ delaiEntreGainsMinutes: 10 });
    const cl = await client();
    const faux = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 360, cleUnique: cle() }, ctx());
    const a = await annulerMouvement(db, { employe: patron, mouvementId: faux.mouvementId, cleUnique: cle(), motif: "360 au lieu de 36" }, ctx());
    expect(a.solde).toBe(0);
    const bon = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: cle() }, ctx());
    expect(bon.solde).toBe(36);
    const jour = await mouvementsDuJour(db, patron, horloge);
    expect(jour.find((l) => l.id === faux.mouvementId)?.annule).toBe(true);
  });

  it("le serveur ne peut pas annuler", async () => {
    const { serveur } = await cafe();
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: cle() }, ctx());
    expect((await erreur(annulerMouvement(db, { employe: serveur, mouvementId: r.mouvementId, cleUnique: cle() }, ctx()))).code).toBe("interdit");
  });

  it("pas deux fois, pas le lendemain, pas chez un autre commerce", async () => {
    const { serveur, patron } = await cafe();
    const autre = await cafe();
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: cle() }, ctx());
    expect((await erreur(annulerMouvement(db, { employe: autre.patron, mouvementId: r.mouvementId, cleUnique: cle() }, ctx()))).code).toBe("mouvement_introuvable");
    await annulerMouvement(db, { employe: patron, mouvementId: r.mouvementId, cleUnique: cle() }, ctx());
    expect((await erreur(annulerMouvement(db, { employe: patron, mouvementId: r.mouvementId, cleUnique: cle() }, ctx()))).code).toBe("deja_annule");
    const r2 = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 36, cleUnique: cle() }, ctx());
    avancer(24 * 60);
    expect((await erreur(annulerMouvement(db, { employe: patron, mouvementId: r2.mouvementId, cleUnique: cle() }, ctx()))).code).toBe("hors_journee");
  });

  it("refuse l'annulation si les points ont déjà été dépensés", async () => {
    const { serveur, patron } = await cafe({ delaiEntreGainsMinutes: 0 });
    const cl = await client();
    const r = await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 130, cleUnique: cle() }, ctx());
    const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.clientId, cl.id));
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: -120, cleUnique: cle() });
    expect((await erreur(annulerMouvement(db, { employe: patron, mouvementId: r.mouvementId, cleUnique: cle() }, ctx()))).code).toBe("solde_insuffisant");
  });

  it("le serveur ne voit que ses propres opérations du jour, le patron voit tout", async () => {
    const { serveur, patron } = await cafe({ delaiEntreGainsMinutes: 0 });
    const a = await client(); const b = await client();
    await crediterPoints(db, { employe: serveur, identification: qr(a.id), montantDh: 10, cleUnique: cle() }, ctx());
    await crediterPoints(db, { employe: patron, identification: qr(b.id), montantDh: 10, cleUnique: cle() }, ctx());
    expect(await mouvementsDuJour(db, serveur, horloge)).toHaveLength(1);
    expect(await mouvementsDuJour(db, patron, horloge)).toHaveLength(2);
  });
});

describe("code fixe de la future carte Wallet", () => {
  it("sert à gagner des points chez ce commerce, avec les mêmes contrôles", async () => {
    const { qrFixeDeLaCarte } = await import("../src/services/points");
    const { serveur } = await cafe({ delaiEntreGainsMinutes: 10 });
    const cl = await client();
    await crediterPoints(db, { employe: serveur, identification: qr(cl.id), montantDh: 10, cleUnique: cle() }, ctx());
    const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.clientId, cl.id));
    const code = await qrFixeDeLaCarte(db, { clientId: cl.id, carteId: carte.id });
    expect(code).toMatch(/^W1\./);
    expect(await qrFixeDeLaCarte(db, { clientId: cl.id, carteId: carte.id })).toBe(code);
    // Le délai entre deux gains s'applique aussi au code fixe.
    expect((await erreur(crediterPoints(db, { employe: serveur, identification: { qr: code }, montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("trop_rapproche");
    avancer(11);
    const r = await crediterPoints(db, { employe: serveur, identification: { qr: code }, montantDh: 20, cleUnique: cle() }, ctx());
    expect(r.solde).toBe(30);
  });

  it("refusé dans un autre commerce, et invalide une fois renouvelé", async () => {
    const { qrFixeDeLaCarte } = await import("../src/services/points");
    const a = await cafe({ delaiEntreGainsMinutes: 0 });
    const b = await cafe();
    const cl = await client();
    await crediterPoints(db, { employe: a.serveur, identification: qr(cl.id), montantDh: 10, cleUnique: cle() }, ctx());
    const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.clientId, cl.id));
    const code = await qrFixeDeLaCarte(db, { clientId: cl.id, carteId: carte.id });
    expect((await erreur(crediterPoints(db, { employe: b.serveur, identification: { qr: code }, montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("qr_invalide");
    const nouveau = await qrFixeDeLaCarte(db, { clientId: cl.id, carteId: carte.id, renouveler: true });
    expect(nouveau).not.toBe(code);
    expect((await erreur(crediterPoints(db, { employe: a.serveur, identification: { qr: code }, montantDh: 20, cleUnique: cle() }, ctx()))).code).toBe("qr_invalide");
    await crediterPoints(db, { employe: a.serveur, identification: { qr: nouveau }, montantDh: 20, cleUnique: cle() }, ctx());
  });
});

describe("position de la boutique", () => {
  it("le patron l'enregistre (arrondie à ~1 m), le serveur ne peut pas, hors du Maroc refusé", async () => {
    const { modifierBoutique, ErreurBoutique } = await import("../src/services/boutiques");
    const { patron, serveur } = await cafe();
    const b = await modifierBoutique(db, { employe: patron, adresse: "Bd Al Massira", latitude: 33.5898761, longitude: -7.6328912 });
    expect([b.latitude, b.longitude]).toEqual([33.58988, -7.63289]);
    await expect(modifierBoutique(db, { employe: serveur, latitude: 33.5, longitude: -7.6 })).rejects.toBeInstanceOf(ErreurBoutique);
    await expect(modifierBoutique(db, { employe: patron, latitude: 48.85, longitude: 2.35 })).rejects.toMatchObject({ code: "position_invalide" });
  });
});
