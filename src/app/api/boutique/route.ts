/** GET /api/boutique : adresse et position de la boutique. PUT : le patron les modifie. */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, sessionEmploye } from "@/lib/http";
import { ErreurBoutique, boutiqueDeLEmploye, modifierBoutique } from "@/services/boutiques";

const statut = { interdit: 403, position_invalide: 400, boutique_introuvable: 404 } as const;

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  return Response.json(await boutiqueDeLEmploye(db(), session.employe));
}

const Schema = z.object({ adresse: z.string().max(200).optional(), latitude: z.number(), longitude: z.number() });

export async function PUT(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const b = await modifierBoutique(db(), { employe: session.employe, ...p });
    return Response.json({ adresse: b.adresse, latitude: b.latitude, longitude: b.longitude });
  } catch (e) {
    if (e instanceof ErreurBoutique) return Response.json({ erreur: e.code }, { status: statut[e.code] });
    throw e;
  }
}
