/**
 * Carte de base « Zellige » : la même pour tous les commerces, avec le logo et la
 * couleur de chacun. Sans état ni requête : utilisable côté serveur (« Mes
 * cartes ») et dans le navigateur (aperçu du patron).
 */
import { CENTRE, COULEURS, NB_CARREAUX, POINTES, carreaux, initiales, type Couleur } from "@/lib/zellige";

/** Logo du commerce dans un rond blanc, ou ses initiales. */
export function LogoCommerce({ nom, logo, couleur }: { nom: string; logo: string | null; couleur: Couleur }) {
  return (
    <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white text-lg font-bold" style={{ color: COULEURS[couleur].fond }}>
      {logo
        // Image déjà réduite à 144 px : l'optimisation de next/image n'apporterait rien.
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} alt="" width={56} height={56} className="size-full object-cover" />
        : <span aria-hidden="true">{initiales(nom)}</span>}
    </span>
  );
}

export function CarteZellige({ commerce, solde, unite, colores, droiteAGauche, children }: {
  commerce: { nom: string; ville: string; couleur: Couleur; logo: string | null };
  solde: number; unite: string; colores: number; droiteAGauche: boolean; children?: React.ReactNode;
}) {
  const { fond, accent } = COULEURS[commerce.couleur];
  return (
    <div className="rounded-2xl p-5 text-white shadow" style={{ backgroundColor: fond }}>
      <div className="flex items-center gap-3">
        <LogoCommerce {...commerce} />
        <div className="min-w-0 flex-1">
          <p className="text-lg leading-snug font-semibold break-words">{commerce.nom}</p>
          <p className="text-sm">{commerce.ville}</p>
        </div>
        <p className="shrink-0 text-end">
          <span className="block text-3xl leading-tight font-bold">{solde}</span>
          <span className="block text-sm">{unite}</span>
        </p>
      </div>
      <svg role="img" aria-label={`${colores}/${NB_CARREAUX}`} viewBox="0 0 312 104" className="my-4 block h-auto w-full">
        {carreaux(colores, accent, 6, droiteAGauche).map((c, i) => (
          <g key={i} transform={`translate(${c.x} ${c.y})`} opacity={c.plein ? 1 : 0.18}>
            <path d={POINTES} fill={c.pointes} />
            <path d={CENTRE} fill={c.centre} />
          </g>
        ))}
      </svg>
      {children}
    </div>
  );
}
