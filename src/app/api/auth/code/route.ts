/** POST /api/auth/code : envoie un code de vérification au numéro. */
import { z } from "zod";
import { db } from "@/db";
import { envoyeurParDefaut } from "@/lib/envoi-code";
import { contexteRequete, corps, reponseErreur } from "@/lib/http";
import { secretAuth } from "@/lib/secret";
import { demanderCode } from "@/services/comptes";

const Schema = z.object({
  telephone: z.string().max(30),
  canal: z.enum(["sms", "whatsapp"]).optional(),
  langue: z.enum(["fr", "ar"]).optional(),
});

export async function POST(req: Request) {
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const { ip } = await contexteRequete();
    const r = await demanderCode(db(), { ...p, ip }, { maintenant: new Date(), secret: secretAuth(), envoyeur: envoyeurParDefaut() });
    return Response.json({ envoye: true, expireLe: r.expireLe });
  } catch (e) {
    return reponseErreur(e);
  }
}
