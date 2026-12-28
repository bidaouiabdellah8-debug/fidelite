/** POST /api/mouvements/gain : scan du QR client (ou numéro) + montant → ajoute les points. */
import { z } from "zod";
import { db } from "@/db";
import { corps, nonConnecte, reponseErreur, sessionEmploye } from "@/lib/http";
import { secretQr } from "@/lib/qr";
import { crediterPoints } from "@/services/points";

const Schema = z.object({
  qr: z.string().max(200).optional(),
  telephone: z.string().max(30).optional(),
  montantDh: z.number().positive().max(100_000),
  cleUnique: z.string().min(8).max(64),
  /** Gain fait hors connexion : heure du scan sur le téléphone de la caisse. */
  scanneLe: z.iso.datetime({ offset: true }).optional(),
}).refine((v) => Boolean(v.qr) !== Boolean(v.telephone), "qr ou telephone");

export async function POST(req: Request) {
  const session = await sessionEmploye();
  if (!session) return nonConnecte();
  const p = await corps(req, Schema);
  if (p instanceof Response) return p;
  try {
    const r = await crediterPoints(db(), {
      employe: session.employe, montantDh: p.montantDh, cleUnique: p.cleUnique,
      scanneLe: p.scanneLe ? new Date(p.scanneLe) : undefined,
      identification: p.qr ? { qr: p.qr } : { telephone: p.telephone! },
    }, { maintenant: new Date(), secretQr: secretQr() });
    return Response.json(r, { status: r.rejoue ? 200 : 201 });
  } catch (e) {
    return reponseErreur(e);
  }
}
