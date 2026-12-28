/** GET /api/admin/journal : les 100 dernières actions sensibles. */
import { db } from "@/db";
import { nonConnecte, sessionAdmin } from "@/lib/http";
import { lireJournal } from "@/services/admin";

export async function GET() {
  if (!(await sessionAdmin())) return nonConnecte();
  return Response.json(await lireJournal(db()), { headers: { "cache-control": "no-store" } });
}
