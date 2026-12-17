/** POST /api/auth/verifier : vérifie le code, crée le compte si besoin, ouvre la session. */
import { z } from "zod";
import { db } from "@/db";
import { COOKIE_CLIENT, contexteRequete, corps, poserCookie, reponseErreur } from "@/lib/http";
import { secretAuth } from "@/lib/secret";
import { LIMITES, verifierCode } from "@/services/comptes";

const Schema = z.object({
  telephone: z.string().max(30),
  code: z.string().max(10),
  prenom: z.string().max(80).optional(),
  accordMarketing: z.boolean().optional(),
  langue: z.enum(["fr", "ar"]).optional(),
  commerceSlug: z.string().max(80).optional(),
});

export async function POST(req: Request) {
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const maintenant = new Date();
    const r = await verifierCode(db(), { ...p, ...(await contexteRequete()) }, { maintenant, secret: secretAuth() });
    await poserCookie(COOKIE_CLIENT, r.jeton, new Date(maintenant.getTime() + LIMITES.sessionClientJours * 86_400_000));
    return Response.json({ nouveauClient: r.nouveauClient, carte: r.carte });
  } catch (e) {
    return reponseErreur(e);
  }
}
