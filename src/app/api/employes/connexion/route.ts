/** POST /api/employes/connexion : connexion d'un employé avec son PIN. */
import { z } from "zod";
import { db } from "@/db";
import { COOKIE_EMPLOYE, contexteRequete, corps, poserCookie, reponseErreur } from "@/lib/http";
import { LIMITES, connecterEmploye } from "@/services/comptes";

const Schema = z.object({ commerceSlug: z.string().max(80), pin: z.string().max(10) });

export async function POST(req: Request) {
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const maintenant = new Date();
    const r = await connecterEmploye(db(), { ...p, ...(await contexteRequete()) }, { maintenant });
    await poserCookie(COOKIE_EMPLOYE, r.jeton, new Date(maintenant.getTime() + LIMITES.sessionEmployeHeures * 3_600_000));
    return Response.json({ employe: r.employe, commerce: r.commerce });
  } catch (e) {
    return reponseErreur(e);
  }
}
