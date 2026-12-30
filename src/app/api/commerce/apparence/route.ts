/** GET /api/commerce/apparence : logo et couleur de la carte du commerce. PUT : le patron les modifie. */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, sessionEmploye } from "@/lib/http";
import { ErreurApparence, lireApparence, modifierApparence } from "@/services/apparence";

const statut = { interdit: 403, couleur_invalide: 400, logo_invalide: 400, commerce_introuvable: 404 } as const;

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  return Response.json(await lireApparence(db(), session.employe.commercantId));
}

const Schema = z.object({
  couleur: z.string().max(20),
  // Images PNG en base64, déjà mises à la bonne taille par le navigateur.
  logo: z.object({ image: z.base64().max(1_600_000), vignette: z.base64().max(140_000) }).nullable().optional(),
});

export async function PUT(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    return Response.json(await modifierApparence(db(), { employe: session.employe, ...p }, { maintenant: new Date() }));
  } catch (e) {
    if (e instanceof ErreurApparence) return Response.json({ erreur: e.code }, { status: statut[e.code] });
    throw e;
  }
}
