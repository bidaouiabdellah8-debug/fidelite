/** GET /api/sante : utilisé par Docker et la supervision pour savoir si l'appli et la base répondent. */
import { sql } from "drizzle-orm";
import { db } from "@/db";

export async function GET() {
  try {
    const r = await db().execute(sql`SELECT count(*)::int AS ecarts FROM controle_soldes WHERE solde_cache <> solde_registre`);
    const ecarts = (r.rows[0] as { ecarts: number }).ecarts;
    return Response.json({ statut: "ok", base: "ok", soldesCoherents: ecarts === 0 });
  } catch {
    return Response.json({ statut: "erreur", base: "injoignable" }, { status: 503 });
  }
}
