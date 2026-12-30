/**
 * GET /api/zellige/{couleur}/{0 à 12} : image des carreaux pour la carte Google
 * Wallet (1032 × 812, taille conseillée par Google, sans texte). 104 images
 * possibles en tout, sans rien de personnel.
 */
import { ImageResponse } from "next/og";
import { CENTRE, COULEURS, NB_CARREAUX, POINTES, carreaux, estCouleur } from "@/lib/zellige";

export async function GET(_req: Request, { params }: RouteContext<"/api/zellige/[couleur]/[nombre]">) {
  const { couleur, nombre } = await params;
  if (!estCouleur(couleur) || !/^\d{1,2}$/.test(nombre) || Number(nombre) > NB_CARREAUX) return new Response(null, { status: 404 });
  const { fond, accent } = COULEURS[couleur];
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: fond }}>
      <svg width="856" height="642" viewBox="0 0 208 156">
        {carreaux(Number(nombre), accent, 4).map((c, i) => (
          <g key={i} transform={`translate(${c.x} ${c.y})`} opacity={c.plein ? 1 : 0.18}>
            <path d={POINTES} fill={c.pointes} />
            <path d={CENTRE} fill={c.centre} />
          </g>
        ))}
      </svg>
    </div>,
    { width: 1032, height: 812, headers: { "cache-control": "public, max-age=31536000, immutable" } },
  );
}
