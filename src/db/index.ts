import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export function creerDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL manquant (voir .env.example)");
  const pool = new Pool({ connectionString: url, max: 10 });
  return { db: drizzle(pool, { schema, casing: "snake_case" }), pool };
}

export type Db = ReturnType<typeof creerDb>["db"];

// Une seule connexion partagée par le serveur Next.js (survit au rechargement en dev).
const g = globalThis as unknown as { __fidelite?: ReturnType<typeof creerDb> };
export function db(): Db {
  g.__fidelite ??= creerDb();
  return g.__fidelite.db;
}
export { schema };
