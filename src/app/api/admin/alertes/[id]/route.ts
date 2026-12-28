/** POST /api/admin/alertes/{id} : classer une alerte « normal » ou « fraude ». */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, sessionAdmin } from "@/lib/http";
import { traiterAlerte } from "@/services/alertes";

const Schema = z.object({ conclusion: z.enum(["normal", "fraude"]) });

export async function POST(req: Request, { params }: RouteContext<"/api/admin/alertes/[id]">) {
  const session = await sessionAdmin();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  const a = await traiterAlerte(db(), { alerteId: id, administrateurId: session.admin.id, conclusion: p.conclusion }, { maintenant: new Date() });
  return a ? Response.json({ ok: true }) : Response.json({ erreur: "alerte_introuvable" }, { status: 404 });
}
