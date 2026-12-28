/** POST /api/offres/{id}/retirer : le patron retire une offre avant sa fin. */
import { db } from "@/db";
import { nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { retirerOffre } from "@/services/offres";

export async function POST(_req: Request, { params }: RouteContext<"/api/offres/[id]/retirer">) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    await retirerOffre(db(), { employe: session.employe, offreId: id }, { maintenant: new Date() });
    return Response.json({ ok: true });
  } catch (e) {
    return reponseErreur(e);
  }
}
