/** GET /api/statistiques?jours=7|30|90 : chiffres du commerce (patron). */
import { db } from "@/db";
import { nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { PERIODES_STATS, statistiquesCommerce, type PeriodeStats } from "@/services/statistiques";

export async function GET(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const demande = Number(new URL(req.url).searchParams.get("jours") ?? 30);
  const jours = (PERIODES_STATS as readonly number[]).includes(demande) ? (demande as PeriodeStats) : 30;
  try {
    const stats = await statistiquesCommerce(db(), session.employe, { jours }, { maintenant: new Date() });
    return Response.json(stats, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return reponseErreur(e);
  }
}
