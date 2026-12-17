import "dotenv/config";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { creerDb } from "../src/db/index.ts";

const { db, pool } = creerDb();
await migrate(db, { migrationsFolder: "./drizzle" });
console.log("Base à jour.");
await pool.end();
