/** Semaine 9 : droits du client (accès à ses données, suppression du compte). */
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import type { EnvoyeurCode } from "../src/lib/envoi-code";
import { demanderCode, lireSession, verifierCode } from "../src/services/comptes";
import { donneesDuClient, supprimerCompteClient } from "../src/services/droits-client";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secret = "secret-de-test-secret-de-test-0123456789";
let dernierCode = "";
const envoyeur: EnvoyeurCode = { envoyer: async (_t, code) => { dernierCode = code; } };
let horloge = new Date("2027-06-01T10:00:00Z");
const avancer = (min: number) => (horloge = new Date(horloge.getTime() + min * 60_000));

async function inscrire(slug: string, telephone: string) {
  avancer(2);
  await demanderCode(db, { telephone }, { maintenant: horloge, secret, envoyeur });
  return verifierCode(db, { telephone, code: dernierCode, accordMarketing: true, commerceSlug: slug, prenom: "Salma" }, { maintenant: horloge, secret });
}

async function cafe() {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Safi" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: 20 });
  await db.insert(s.boutiques).values({ commercantId: c.id });
  return c;
}
const numero = () => `06${String(Math.floor(1e7 + Math.random() * 9e7))}`;

describe("droits du client", () => {
  it("télécharge toutes ses données : cartes, mouvements, accords", async () => {
    const c = await cafe();
    const tel = numero();
    const r = await inscrire(c.slug, tel);
    const d = await donneesDuClient(db, r.clientId);
    expect(d?.client).toMatchObject({ telephone: `+212${tel.slice(1)}`, prenom: "Salma" });
    expect(d?.cartes).toHaveLength(1);
    expect(d?.cartes[0]).toMatchObject({ commerce: c.nom, solde: 20, accordOffres: true, mouvements: [{ type: "bonus", points: 20 }] });
  });

  it("supprime le compte : anonyme, déconnecté, registre gardé, réinscription possible avec le même numéro", async () => {
    const c = await cafe();
    const tel = numero();
    const r = await inscrire(c.slug, tel);
    const carte = await db.query.cartes.findFirst({ where: eq(s.cartes.clientId, r.clientId) });
    await db.update(s.cartes).set({ qrFixe: `W1.${randomUUID().replaceAll("-", "").slice(0, 22)}` }).where(eq(s.cartes.id, carte!.id));

    expect(await supprimerCompteClient(db, { clientId: r.clientId }, { maintenant: horloge })).toBe(true);
    expect(await supprimerCompteClient(db, { clientId: r.clientId }, { maintenant: horloge })).toBe(false);

    const client = await db.query.clients.findFirst({ where: eq(s.clients.id, r.clientId) });
    expect(client).toMatchObject({ prenom: null, accordMarketing: false });
    expect(client?.telephone).not.toContain(tel.slice(1));
    expect(client?.supprimeLe).toBeInstanceOf(Date);
    expect(await lireSession(db, r.jeton, horloge)).toBeNull();
    expect(await donneesDuClient(db, r.clientId)).toBeNull();

    const apres = await db.query.cartes.findFirst({ where: eq(s.cartes.id, carte!.id) });
    expect(apres).toMatchObject({ accordOffres: false, qrFixe: null });
    expect(await db.select().from(s.mouvements).where(eq(s.mouvements.carteId, carte!.id))).toHaveLength(1);

    const nouveau = await inscrire(c.slug, tel);
    expect(nouveau.clientId).not.toBe(r.clientId);
  });
});
