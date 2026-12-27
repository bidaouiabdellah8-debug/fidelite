/** GET /api/echanges/{id} : l'écran du client vérifie si le serveur a validé. */
import { db } from "@/db";
import { nonConnecte, reponseErreur, sessionClient } from "@/lib/http";
import { etatEchange } from "@/services/recompenses";

export async function GET(_req: Request, { params }: RouteContext<"/api/echanges/[id]">) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    return Response.json(await etatEchange(db(), { clientId: session.client.id, echangeId: id }, new Date()), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return reponseErreur(e);
  }
}
