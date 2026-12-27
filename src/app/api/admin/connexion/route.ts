/** POST /api/admin/connexion : connexion à la console administrateur. */
import { z } from "zod";
import { db } from "@/db";
import { COOKIE_ADMIN, contexteRequete, corps, poserCookie, reponseErreur } from "@/lib/http";
import { connecterAdmin } from "@/services/admin";

const Schema = z.object({ identifiant: z.string().min(1).max(40), motDePasse: z.string().min(1).max(200) });

export async function POST(req: Request) {
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const r = await connecterAdmin(db(), p, { maintenant: new Date(), ...(await contexteRequete()) });
    await poserCookie(COOKIE_ADMIN, r.jeton, r.expireLe);
    return Response.json({ admin: r.admin });
  } catch (e) {
    return reponseErreur(e);
  }
}
