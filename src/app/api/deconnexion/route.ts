/** POST /api/deconnexion : ferme la session client ou employé de cet appareil. */
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { COOKIE_CLIENT, COOKIE_EMPLOYE, corps } from "@/lib/http";
import { revoquerSession } from "@/services/comptes";

const Schema = z.object({ type: z.enum(["client", "employe"]) });

export async function POST(req: Request) {
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  const nom = p.type === "client" ? COOKIE_CLIENT : COOKIE_EMPLOYE;
  const jar = await cookies();
  const jeton = jar.get(nom)?.value;
  if (jeton) await revoquerSession(db(), jeton, new Date());
  jar.delete(nom);
  return Response.json({ ok: true });
}
