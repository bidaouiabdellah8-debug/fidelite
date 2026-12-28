/** POST /api/moi/cartes/{id}/offres : le client accepte ou refuse les offres de ce commerce. */
import { z } from "zod";
import { db } from "@/db";
import { contexteRequete, corps, nonConnecte, reponseErreur, sessionClient } from "@/lib/http";
import { changerAccordOffres } from "@/services/offres";

const Schema = z.object({ accord: z.boolean() });

export async function POST(req: Request, { params }: RouteContext<"/api/moi/cartes/[id]/offres">) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    const { ip } = await contexteRequete();
    await changerAccordOffres(db(), { clientId: session.client.id, carteId: id, accord: p.accord, ip }, { maintenant: new Date() });
    return Response.json({ accord: p.accord });
  } catch (e) {
    return reponseErreur(e);
  }
}
