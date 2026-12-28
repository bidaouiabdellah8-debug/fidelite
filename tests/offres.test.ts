import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import type { EnvoyeurCode } from "../src/lib/envoi-code";
import { cartesDuClient } from "../src/services/cartes";
import { demanderCode, verifierCode } from "../src/services/comptes";
import { ErreurOffre, LIMITES_OFFRES, changerAccordOffres, creerOffre, offresDuCommerce, retirerOffre } from "../src/services/offres";
import type { Employe } from "../src/services/points";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secret = "secret-de-test-secret-de-test-0123456789";
let dernierCode = "";
const envoyeur: EnvoyeurCode = { envoyer: async (_t, code) => { dernierCode = code; } };
let horloge = new Date("2027-03-01T10:00:00Z");
const avancer = (min: number) => (horloge = new Date(horloge.getTime() + min * 60_000));
const jours = (n: number) => new Date(horloge.getTime() + n * 86_400_000);
let n = 0;
const numero = () => `07${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;

async function cafe() {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Agadir" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: 0 });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [p, sv] = await db.insert(s.employes).values([
    { boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" },
    { boutiqueId: b.id, nom: "Serveur", role: "serveur", pinHash: "x" },
  ]).returning();
  const emp = (e: typeof p): Employe => ({ id: e.id, role: e.role, boutiqueId: b.id, commercantId: c.id });
  return { c, patron: emp(p), serveur: emp(sv) };
}

/** Inscription par le QR comptoir d'un commerce, case cochée ou non. */
async function inscrire(slug: string, accord: boolean, tel = numero()) {
  avancer(2);
  await demanderCode(db, { telephone: tel }, { maintenant: horloge, secret, envoyeur });
  const r = await verifierCode(db, { telephone: tel, code: dernierCode, accordMarketing: accord, commerceSlug: slug }, { maintenant: horloge, secret });
  return { ...r, tel };
}

async function erreur(p: Promise<unknown>) {
  try { await p; } catch (e) { if (e instanceof ErreurOffre) return e; throw e; }
  throw new Error("aurait dû échouer");
}

describe("accord pour les offres, commerce par commerce (loi 09-08)", () => {
  it("la case cochée au Café A ne vaut pas pour le Café B", async () => {
    const a = await cafe(); const b = await cafe();
    const r = await inscrire(a.c.slug, true);
    await inscrire(b.c.slug, false, r.tel);
    const cartes = await cartesDuClient(db, r.clientId, horloge);
    expect(cartes.find((x) => x.commerce.slug === a.c.slug)?.accordOffres).toBe(true);
    expect(cartes.find((x) => x.commerce.slug === b.c.slug)?.accordOffres).toBe(false);
  });

  it("le client retire son accord à tout moment, et l'offre disparaît de sa carte", async () => {
    const a = await cafe();
    await creerOffre(db, { employe: a.patron, titre: "Jus offert avec le petit-déjeuner", finLe: jours(7) }, { maintenant: horloge });
    const r = await inscrire(a.c.slug, true);
    expect((await cartesDuClient(db, r.clientId, horloge))[0].offres).toHaveLength(1);
    await changerAccordOffres(db, { clientId: r.clientId, carteId: r.carte!.id, accord: false }, { maintenant: horloge });
    expect((await cartesDuClient(db, r.clientId, horloge))[0].offres).toHaveLength(0);
    const traces = await db.select().from(s.journal).where(eq(s.journal.cible, `carte:${r.carte!.id}`));
    expect(traces.map((t) => t.action)).toContain("offres.refuse");
  });

  it("un client ne peut pas changer l'accord de la carte d'un autre", async () => {
    const a = await cafe();
    const r1 = await inscrire(a.c.slug, false);
    const r2 = await inscrire(a.c.slug, false);
    expect((await erreur(changerAccordOffres(db, { clientId: r2.clientId, carteId: r1.carte!.id, accord: true }, { maintenant: horloge }))).code).toBe("carte_introuvable");
  });

  it("sans accord, aucune offre n'est montrée", async () => {
    const a = await cafe();
    await creerOffre(db, { employe: a.patron, titre: "Café à 8 DH", finLe: jours(3) }, { maintenant: horloge });
    const r = await inscrire(a.c.slug, false);
    expect((await cartesDuClient(db, r.clientId, horloge))[0].offres).toEqual([]);
  });
});

describe("offres créées par le patron", () => {
  it("visibles seulement entre le début et la fin, et jusqu'au retrait", async () => {
    const a = await cafe();
    const r = await inscrire(a.c.slug, true);
    const o = await creerOffre(db, { employe: a.patron, titre: "Thé à la menthe offert 15 h-18 h", titreAr: "أتاي فابور", debutLe: jours(1), finLe: jours(3) }, { maintenant: horloge });
    expect((await cartesDuClient(db, r.clientId, horloge))[0].offres).toHaveLength(0);
    expect((await cartesDuClient(db, r.clientId, jours(2)))[0].offres[0]).toMatchObject({ titre: "Thé à la menthe offert 15 h-18 h", titreAr: "أتاي فابور" });
    expect((await cartesDuClient(db, r.clientId, jours(4)))[0].offres).toHaveLength(0);
    await retirerOffre(db, { employe: a.patron, offreId: o.id }, { maintenant: horloge });
    expect((await cartesDuClient(db, r.clientId, jours(2)))[0].offres).toHaveLength(0);
  });

  it("le serveur ne peut ni créer ni retirer d'offre", async () => {
    const a = await cafe();
    expect((await erreur(creerOffre(db, { employe: a.serveur, titre: "Promo", finLe: jours(2) }, { maintenant: horloge }))).code).toBe("interdit");
    const o = await creerOffre(db, { employe: a.patron, titre: "Promo du jour", finLe: jours(2) }, { maintenant: horloge });
    expect((await erreur(retirerOffre(db, { employe: a.serveur, offreId: o.id }, { maintenant: horloge }))).code).toBe("interdit");
  });

  it("un patron ne retire pas l'offre d'un autre commerce", async () => {
    const a = await cafe(); const b = await cafe();
    const o = await creerOffre(db, { employe: a.patron, titre: "Promo du jour", finLe: jours(2) }, { maintenant: horloge });
    expect((await erreur(retirerOffre(db, { employe: b.patron, offreId: o.id }, { maintenant: horloge }))).code).toBe("offre_introuvable");
  });

  it("titre trop court, fin dans le passé ou plus de 60 jours, plus de 5 offres actives", async () => {
    const a = await cafe();
    expect((await erreur(creerOffre(db, { employe: a.patron, titre: "x", finLe: jours(2) }, { maintenant: horloge }))).details.champ).toBe("titre");
    expect((await erreur(creerOffre(db, { employe: a.patron, titre: "Promo", finLe: jours(-1) }, { maintenant: horloge }))).details.champ).toBe("fin");
    expect((await erreur(creerOffre(db, { employe: a.patron, titre: "Promo", finLe: jours(61) }, { maintenant: horloge }))).details.champ).toBe("fin");
    for (let i = 0; i < LIMITES_OFFRES.activesMax; i++) await creerOffre(db, { employe: a.patron, titre: `Offre ${i}`, finLe: jours(5) }, { maintenant: horloge });
    expect((await erreur(creerOffre(db, { employe: a.patron, titre: "Une de trop", finLe: jours(5) }, { maintenant: horloge }))).code).toBe("trop_d_offres");
  });

  it("le patron voit combien de clients verront ses offres", async () => {
    const a = await cafe();
    await inscrire(a.c.slug, true); await inscrire(a.c.slug, true); await inscrire(a.c.slug, false);
    const r = await offresDuCommerce(db, a.patron, horloge);
    expect(r.clientsQuiAcceptent).toBe(2);
  });
});
