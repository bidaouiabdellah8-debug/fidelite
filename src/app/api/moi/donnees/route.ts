/** GET /api/moi/donnees : toutes les données du client connecté, en fichier JSON (loi 09-08, droit d'accès). */
import { db } from "@/db";
import { nonConnecte, sessionClient } from "@/lib/http";
import { donneesDuClient } from "@/services/droits-client";

export async function GET() {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const donnees = await donneesDuClient(db(), session.client.id);
  if (!donnees) return nonConnecte();
  return new Response(JSON.stringify(donnees, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": 'attachment; filename="mes-donnees-fidelite.json"',
      "cache-control": "no-store",
    },
  });
}
