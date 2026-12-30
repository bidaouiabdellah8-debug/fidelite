/** Carte dans Apple Wallet sans abonnement : code fixe montré au client, créé une seule fois. */
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { estQrFixe } from "../src/lib/qr";
import { carteAppleWallet } from "../src/services/cartes";
import { db, nouvelleCarte, pool } from "./outils";

afterAll(() => pool.end());

describe("carte Apple Wallet", () => {
  it("donne le nom du commerce et le code fixe de la carte, toujours le même", async () => {
    const { commercant, client, carte } = await nouvelleCarte();
    const p = { clientId: client.id, carteId: carte.id };
    const r = await carteAppleWallet(db, p);
    expect(r?.commerce).toBe(commercant.nom);
    expect(estQrFixe(r!.qrFixe)).toBe(true);
    expect(await carteAppleWallet(db, p)).toEqual(r);
  });

  it("refuse la carte d'un autre client et un identifiant invalide, sans créer de code", async () => {
    const { client, carte } = await nouvelleCarte();
    const autre = await nouvelleCarte();
    expect(await carteAppleWallet(db, { clientId: autre.client.id, carteId: carte.id })).toBeNull();
    expect(await carteAppleWallet(db, { clientId: client.id, carteId: randomUUID() })).toBeNull();
    expect(await carteAppleWallet(db, { clientId: client.id, carteId: "nimporte" })).toBeNull();
    expect((await db.query.cartes.findFirst({ where: eq(s.cartes.id, carte.id) }))?.qrFixe).toBeNull();
  });

  it("plusieurs premières ouvertures en même temps : un seul code, celui enregistré en base", async () => {
    const { client, carte } = await nouvelleCarte();
    const p = { clientId: client.id, carteId: carte.id };
    const codes = await Promise.all(Array.from({ length: 5 }, () => carteAppleWallet(db, p)));
    const enBase = (await db.query.cartes.findFirst({ where: eq(s.cartes.id, carte.id) }))?.qrFixe;
    expect(new Set(codes.map((c) => c!.qrFixe))).toEqual(new Set([enBase]));
  });
});
