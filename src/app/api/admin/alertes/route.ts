/** GET /api/admin/alertes?traitees=1 : alertes de fraude (ouvertes par défaut). POST : relancer la détection. */
import { db } from "@/db";
import { nonConnecte, sessionAdmin } from "@/lib/http";
import { detecterAlertes, listerAlertes } from "@/services/alertes";

export async function GET(req: Request) {
  if (!(await sessionAdmin())) return nonConnecte();
  const traitees = new URL(req.url).searchParams.get("traitees") === "1";
  return Response.json(await listerAlertes(db(), { traitees }), { headers: { "cache-control": "no-store" } });
}

export async function POST() {
  if (!(await sessionAdmin())) return nonConnecte();
  return Response.json({ nouvelles: await detecterAlertes(db(), { maintenant: new Date() }) });
}
