/** GET /api/moi/qr : QR personnel signé, valable 2 minutes (l'écran le renouvelle tout seul). */
import { emettreQrClient, secretQr } from "@/lib/qr";
import { nonConnecte, sessionClient } from "@/lib/http";

export async function GET() {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const qr = emettreQrClient(secretQr(), session.client.id, new Date());
  return Response.json(qr, { headers: { "cache-control": "no-store" } });
}
