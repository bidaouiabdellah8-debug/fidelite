/** GET /api/admin/tableau : chiffres de la plateforme. */
import { db } from "@/db";
import { nonConnecte, sessionAdmin } from "@/lib/http";
import { tableauDeBord } from "@/services/admin";

export async function GET() {
  if (!(await sessionAdmin())) return nonConnecte();
  return Response.json(await tableauDeBord(db(), new Date()), { headers: { "cache-control": "no-store" } });
}
