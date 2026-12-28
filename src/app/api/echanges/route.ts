/** POST /api/echanges : le client demande une récompense et reçoit un QR d'échange à usage unique (5 min). */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionClient } from "@/lib/http";
import { secretQr } from "@/lib/qr";
import { demanderEchange } from "@/services/recompenses";

const Schema = z.object({ recompenseId: z.uuid() });

export async function POST(req: Request) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    return Response.json(await demanderEchange(db(), { clientId: session.client.id, ...p }, { maintenant: new Date(), secretQr: secretQr() }), { status: 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
