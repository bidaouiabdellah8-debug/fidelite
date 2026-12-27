/** PATCH /api/admin/commerces/{id} : changer le statut (essai, actif, suspendu) ou la formule. */
import { z } from "zod";
import { db } from "@/db";
import { schema as s } from "@/db";
import { contexteRequete, corps, nonConnecte, reponseErreur, sessionAdmin } from "@/lib/http";
import { modifierCommerce } from "@/services/admin";

const Schema = z.object({
  statut: z.enum(s.statutCommercantEnum.enumValues).optional(),
  formule: z.enum(s.formuleEnum.enumValues).optional(),
});

export async function PATCH(req: Request, { params }: RouteContext<"/api/admin/commerces/[id]">) {
  const session = await sessionAdmin();
  if (!session) return nonConnecte();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const c = await modifierCommerce(db(), session.admin.id, { commercantId: id, ...p }, { maintenant: new Date(), ...(await contexteRequete()) });
    return Response.json({ id: c.id, statut: c.statut, formule: c.formule });
  } catch (e) {
    return reponseErreur(e);
  }
}
