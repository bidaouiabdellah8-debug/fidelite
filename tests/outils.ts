import { randomUUID } from "node:crypto";
import { creerDb, schema as s } from "../src/db";

export const { db, pool } = creerDb(process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/fidelite_test");

/** Crée un commerce + une carte client vides, isolés pour chaque test. */
export async function nouvelleCarte() {
  const id = randomUUID().slice(0, 8);
  const [commercant] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Rabat" }).returning();
  const [client] = await db.insert(s.clients).values({ telephone: `+2126${Math.floor(1e7 + Math.random() * 9e7)}` }).returning();
  const [carte] = await db.insert(s.cartes).values({ clientId: client.id, commercantId: commercant.id }).returning();
  return { commercant, client, carte };
}

export const cle = () => randomUUID();
