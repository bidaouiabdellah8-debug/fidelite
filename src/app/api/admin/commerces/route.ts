/** GET /api/admin/commerces : tous les commerces et leur activité. POST : créer un commerce et son patron. */
import { db } from "@/db";
import { contexteRequete, corps, nonConnecte, reponseErreur, sessionAdmin } from "@/lib/http";
import { SchemaNouveauCommerce, creerCommerce, listerCommerces } from "@/services/admin";

export async function GET() {
  if (!(await sessionAdmin())) return nonConnecte();
  return Response.json(await listerCommerces(db(), new Date()), { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const session = await sessionAdmin();
  if (!session) return nonConnecte();
  const p = await corps(req, SchemaNouveauCommerce);
  if (p instanceof Response) return p;
  try {
    const r = await creerCommerce(db(), session.admin.id, p, { maintenant: new Date(), ...(await contexteRequete()) });
    return Response.json(r, { status: 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
