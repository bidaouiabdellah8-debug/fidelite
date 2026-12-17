/** Recrée la base de test à zéro puis applique toutes les migrations. */
import { Client } from "pg";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { creerDb } from "../src/db";

export default async function preparerBase() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres@127.0.0.1:5432/fidelite_test";
  process.env.TEST_DATABASE_URL = url;
  const c = new Client({ connectionString: url });
  await c.connect();
  await c.query("DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;");
  await c.end();
  const { db, pool } = creerDb(url);
  await migrate(db, { migrationsFolder: "./drizzle" });
  await pool.end();
}
