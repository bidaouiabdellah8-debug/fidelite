/**
 * GET /api/moi/cartes/{id}/wallet : redirige vers « Ajouter à Google Wallet »
 * pour cette carte du client connecté. 404 si Google Wallet n'est pas configuré.
 */
import { db } from "@/db";
import { configWallet } from "@/lib/google-wallet";
import { nonConnecte, reponseErreur, sessionClient } from "@/lib/http";
import { lienGoogleWallet } from "@/services/wallet";

export async function GET(_req: Request, { params }: RouteContext<"/api/moi/cartes/[id]/wallet">) {
  const session = await sessionClient();
  if (!session) return nonConnecte();
  const config = configWallet();
  if (!config) return Response.json({ erreur: "wallet_non_configure" }, { status: 404 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ erreur: "requete_invalide" }, { status: 400 });
  try {
    const url = await lienGoogleWallet(db(), config, { clientId: session.client.id, carteId: id }, { maintenant: new Date() });
    return new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store" } });
  } catch (e) {
    return reponseErreur(e);
  }
}
