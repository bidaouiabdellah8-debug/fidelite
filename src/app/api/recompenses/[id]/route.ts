/** PUT /api/recompenses/{id} : le patron modifie (nom, prix, stock) ou désactive une récompense. */
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { SchemaRecompense, enregistrerRecompense } from "@/services/recompenses";

export async function PUT(req: Request, { params }: RouteContext<"/api/recompenses/[id]">) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  const p = await corps(req, SchemaRecompense);
  if (p instanceof Response) return p;
  try {
    return Response.json(await enregistrerRecompense(db(), { employe: session.employe, id, ...p }));
  } catch (e) {
    return reponseErreur(e);
  }
}
