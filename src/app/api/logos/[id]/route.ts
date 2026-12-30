/**
 * GET /api/logos/{commerce}?v=… : logo d'un commerce (PNG 660 px, ou 144 px avec
 * `taille=petite`). Public : Google Wallet doit pouvoir le télécharger. L'adresse
 * change avec le logo, donc le téléphone peut le garder en mémoire.
 */
import { db } from "@/db";
import { fichierLogo } from "@/services/apparence";

export async function GET(req: Request, { params }: RouteContext<"/api/logos/[id]">) {
  const { id } = await params;
  const png = await fichierLogo(db(), id, new URL(req.url).searchParams.get("taille") === "petite");
  if (!png) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(png), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
