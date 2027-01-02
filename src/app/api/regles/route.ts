/** GET /api/regles : règles de points du commerce. PUT : le patron les modifie. */
import { db } from "@/db";
import { corps, nonConnecte, sessionEmploye } from "@/lib/http";
import { ErreurRegles, SchemaRegles, lireRegles, modifierRegles } from "@/services/regles";

const statut = { interdit: 403, regles_introuvables: 404 } as const;
const repondre = async (action: () => Promise<unknown>) => {
  try {
    return Response.json(await action(), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ErreurRegles) return Response.json({ erreur: e.code }, { status: statut[e.code] });
    throw e;
  }
};

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  return repondre(() => lireRegles(db(), session.employe));
}

export async function PUT(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const regles = await corps(req, SchemaRegles);
  if (regles instanceof Response) return regles;
  return repondre(() => modifierRegles(db(), { employe: session.employe, regles }, { maintenant: new Date() }));
}
