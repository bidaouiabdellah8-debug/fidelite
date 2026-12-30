/** POST /api/moi/supprimer : le client supprime son compte (rendu anonyme, points perdus). */
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { COOKIE_CLIENT, contexteRequete, corps, nonConnecte, sessionClient } from "@/lib/http";
import { supprimerCompteClient } from "@/services/droits-client";

const Schema = z.object({ confirmer: z.literal(true) });

export async function POST(req: Request) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  const { ip } = await contexteRequete();
  await supprimerCompteClient(db(), { clientId: session.client.id, ip }, { maintenant: new Date() });
  (await cookies()).delete(COOKIE_CLIENT);
  return Response.json({ ok: true });
}
