/** GET /api/mouvements/jour : opérations du jour (toutes pour le patron, les siennes pour un serveur). */
import { db } from "@/db";
import { nonConnecte, sessionEmploye } from "@/lib/http";
import { mouvementsDuJour } from "@/services/points";

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  return Response.json({ mouvements: await mouvementsDuJour(db(), session.employe, new Date()) }, { headers: { "cache-control": "no-store" } });
}
