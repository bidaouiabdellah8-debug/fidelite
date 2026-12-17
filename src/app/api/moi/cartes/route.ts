/** GET /api/moi/cartes : les cartes et soldes du client connecté. */
import { db } from "@/db";
import { sessionClient } from "@/lib/http";
import { cartesDuClient } from "@/services/cartes";

export async function GET() {
  const session = await sessionClient();
  if (!session) return Response.json({ erreur: "non_connecte" }, { status: 401 });
  return Response.json({ cartes: await cartesDuClient(db(), session.client.id) });
}
