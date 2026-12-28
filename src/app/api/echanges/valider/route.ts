/** POST /api/echanges/valider : le serveur scanne le QR d'échange → points retirés, « Servir : … ». */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { secretQr } from "@/lib/qr";
import { validerEchange } from "@/services/recompenses";

const Schema = z.object({ qr: z.string().max(200) });

export async function POST(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    return Response.json(await validerEchange(db(), { employe: session.employe, qr: p.qr }, { maintenant: new Date(), secretQr: secretQr() }));
  } catch (e) {
    return reponseErreur(e);
  }
}
