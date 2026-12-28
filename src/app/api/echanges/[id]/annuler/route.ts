/** POST /api/echanges/{id}/annuler : le client renonce à sa demande. */
import { db } from "@/db";
import { nonConnecte, reponseErreur, sessionClient } from "@/lib/http";
import { annulerEchangeClient } from "@/services/recompenses";

export async function POST(_req: Request, { params }: RouteContext<"/api/echanges/[id]/annuler">) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    await annulerEchangeClient(db(), { clientId: session.client.id, echangeId: id });
    return Response.json({ ok: true });
  } catch (e) {
    return reponseErreur(e);
  }
}
