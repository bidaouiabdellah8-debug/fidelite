/** POST /api/employes/{id}/retirer : le patron retire un serveur ; ses appareils sont déconnectés. */
import { db } from "@/db";
import { nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { retirerServeur } from "@/services/comptes";

export async function POST(_req: Request, { params }: RouteContext<"/api/employes/[id]/retirer">) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    await retirerServeur(db(), { patron: session.employe, employeId: id }, { maintenant: new Date() });
    return Response.json({ ok: true });
  } catch (e) {
    return reponseErreur(e);
  }
}
