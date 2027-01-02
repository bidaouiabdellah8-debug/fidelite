/** GET /api/employes : l'équipe du commerce. POST : le patron ajoute un serveur avec son PIN. */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { ajouterServeur, listerEquipe } from "@/services/comptes";

const Schema = z.object({ nom: z.string().trim().min(2).max(80), pin: z.string().max(10) });

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  try {
    return Response.json({ employes: await listerEquipe(db(), session.employe) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return reponseErreur(e);
  }
}

export async function POST(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    return Response.json(await ajouterServeur(db(), { patron: session.employe, ...p }), { status: 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
