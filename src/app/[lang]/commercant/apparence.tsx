"use client";
/** Le patron met son logo et choisit sa couleur, avec l'aperçu de la vraie carte du client. */
import { useEffect, useRef, useState } from "react";
import { messageErreur, t } from "@/lib/texte";
import { COULEURS, COULEUR_PAR_DEFAUT, NOMS_COULEURS, type Couleur } from "@/lib/zellige";
import { CarteZellige } from "../carte-zellige";
import type { Dictionnaire, Langue } from "../dictionnaires";

const LOGO_PX = 660;
const VIGNETTE_PX = 144;

/** Image centrée sur un carré blanc. À 70 %, un logo carré tient en entier dans le rond. */
function dessiner(img: HTMLImageElement, px: number, zoom: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = px;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#ffffff";
  c.fillRect(0, 0, px, px);
  c.imageSmoothingQuality = "high";
  // Un SVG sans dimensions vaut 0 dans certains navigateurs : on le traite comme un carré.
  const l = img.naturalWidth || 1, h = img.naturalHeight || 1;
  const echelle = (px * zoom) / 100 / Math.max(l, h);
  c.drawImage(img, (px - l * echelle) / 2, (px - h * echelle) / 2, l * echelle, h * echelle);
  return canvas.toDataURL("image/png");
}
const base64 = (url: string) => url.slice(url.indexOf(",") + 1);

type Apparence = { nom: string; ville: string; couleur: Couleur; logo: string | null };

export function ApparenceCarte({ d, lang }: { d: Pick<Dictionnaire, "apparence" | "erreurs" | "moi">; lang: Langue }) {
  const a = d.apparence;
  const [carte, setCarte] = useState<Apparence>({ nom: "", ville: "", couleur: COULEUR_PAR_DEFAUT, logo: null });
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(70);
  const [retire, setRetire] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const champ = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let fini = false;
    fetch("/api/commerce/apparence", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((j: Apparence | null) => { if (!fini && j) setCarte(j); }).catch(() => {});
    return () => { fini = true; };
  }, []);

  function choisir(f: File | undefined) {
    if (!f) return;
    setMessage(null);
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      setImage(img); setZoom(70); setRetire(false);
      setCarte((c) => ({ ...c, logo: dessiner(img, VIGNETTE_PX, 70) }));
    };
    img.onerror = () => { URL.revokeObjectURL(url); setMessage({ ok: false, texte: d.erreurs.logo_invalide }); };
    img.src = url;
  }

  function agrandir(z: number) {
    setZoom(z);
    if (image) setCarte((c) => ({ ...c, logo: dessiner(image, VIGNETTE_PX, z) }));
  }

  function retirer() {
    setImage(null); setRetire(true); setMessage(null);
    setCarte((c) => ({ ...c, logo: null }));
    if (champ.current) champ.current.value = "";
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null); setEnvoi(true);
    const logo = image
      ? { image: base64(dessiner(image, LOGO_PX, zoom)), vignette: base64(dessiner(image, VIGNETTE_PX, zoom)) }
      : retire ? null : undefined;
    const r = await fetch("/api/commerce/apparence", {
      method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ couleur: carte.couleur, logo }),
    }).catch(() => null);
    setEnvoi(false);
    if (!r) return setMessage({ ok: false, texte: d.erreurs.reseau });
    if (!r.ok) return setMessage({ ok: false, texte: messageErreur(d.erreurs, await r.json().catch(() => null)) });
    setCarte(await r.json()); setImage(null); setRetire(false);
    if (champ.current) champ.current.value = "";
    setMessage({ ok: true, texte: a.enregistre });
  }

  return (
    <form onSubmit={enregistrer} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
      <p className="font-semibold">{a.titre}</p>
      <p className="text-xs text-stone-500">{a.pourquoi}</p>
      <CarteZellige commerce={carte} solde={86} unite={t(d.moi.solde, { n: "" }).trim()} colores={8} droiteAGauche={lang === "ar"}>
        <p className="text-sm">{a.exemple}</p>
      </CarteZellige>

      <label className="block cursor-pointer rounded-xl border border-teal-700 px-3 py-3 text-center text-teal-800 focus-within:ring-2 focus-within:ring-teal-600">
        {carte.logo ? a.changer : a.choisir}
        <input ref={champ} type="file" accept="image/*" className="sr-only" onChange={(e) => choisir(e.target.files?.[0])} />
      </label>
      {image && (
        <label className="block text-sm">
          {a.taille}
          <input type="range" min={50} max={130} step={5} value={zoom} onChange={(e) => agrandir(Number(e.target.value))} className="block h-11 w-full accent-teal-700" />
        </label>
      )}
      {carte.logo && (
        <button type="button" onClick={retirer} className="min-h-11 w-full text-sm text-red-700 underline">{a.retirer}</button>
      )}

      <fieldset>
        <legend className="mb-2 text-sm">{a.couleur}</legend>
        <div className="grid grid-cols-4 gap-2">
          {NOMS_COULEURS.map((c) => (
            <label key={c} className="flex cursor-pointer flex-col items-center gap-1 text-xs">
              <input type="radio" name="couleur" value={c} checked={carte.couleur === c} onChange={() => setCarte((x) => ({ ...x, couleur: c }))} className="peer sr-only" />
              <span className="block h-11 w-full rounded-xl ring-stone-900 ring-offset-2 peer-checked:ring-2 peer-focus-visible:ring-4" style={{ backgroundColor: COULEURS[c].fond }} />
              {a.couleurs[c]}
            </label>
          ))}
        </div>
      </fieldset>

      <button className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={envoi || !carte.nom}>{a.enregistrer}</button>
      {message && <p role="status" className={`rounded-lg p-3 text-sm ${message.ok ? "bg-teal-50 text-teal-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
    </form>
  );
}
