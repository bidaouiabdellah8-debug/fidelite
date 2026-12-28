/** GET /api/offres : offres en cours du commerce (patron). POST : créer une offre. */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { creerOffre, offresDuCommerce } from "@/services/offres";

export async function GET() {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  try {
    return Response.json(await offresDuCommerce(db(), session.employe, new Date()), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    return reponseErreur(e);
  }
}

const Schema = z.object({
  titre: z.string().max(60),
  titreAr: z.string().max(60).optional(),
  details: z.string().max(280).optional(),
  detailsAr: z.string().max(280).optional(),
  debutLe: z.iso.datetime({ offset: true }).optional(),
  finLe: z.iso.datetime({ offset: true }),
});

export async function POST(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const offre = await creerOffre(db(), {
      employe: session.employe, ...p,
      debutLe: p.debutLe ? new Date(p.debutLe) : undefined, finLe: new Date(p.finLe),
    }, { maintenant: new Date() });
    return Response.json(offre, { status: 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
