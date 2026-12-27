/** GET /api/recompenses : catalogue du commerce. POST : le patron ajoute une récompense. */
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { SchemaRecompense, catalogue, enregistrerRecompense } from "@/services/recompenses";


export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  return Response.json({ recompenses: await catalogue(db(), session.employe.commercantId) }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, SchemaRecompense);
  if (p instanceof Response) return p;
  try {
    return Response.json(await enregistrerRecompense(db(), { employe: session.employe, ...p }), { status: 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
