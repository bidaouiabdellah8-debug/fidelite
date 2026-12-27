/** POST /api/mouvements/{id}/annuler : annule une erreur du jour (patron seulement). */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { annulerMouvement } from "@/services/points";

const Schema = z.object({ cleUnique: z.string().min(8).max(64), motif: z.string().max(200).optional() });

export async function POST(req: Request, { params }: RouteContext<"/api/mouvements/[id]/annuler">) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    return Response.json(await annulerMouvement(db(), { employe: session.employe, mouvementId: id, ...p }, { maintenant: new Date() }));
  } catch (e) {
    return reponseErreur(e);
  }
}
