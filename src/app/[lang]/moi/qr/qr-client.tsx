"use client";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { montrerALaCaisse } from "@/lib/essai";
import { t } from "@/lib/texte";
import type { Dictionnaire } from "../../dictionnaires";

/** Affiche le QR signé et le renouvelle 15 secondes avant qu'il expire. */
export function QrClient({ essai, d }: { essai: boolean; d: Pick<Dictionnaire, "qr" | "echange" | "erreurs"> }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [contenuQr, setContenuQr] = useState("");
  const [expireLe, setExpireLe] = useState<number>(0);
  const [reste, setReste] = useState<number>(0);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let annule = false;
    let minuteur: ReturnType<typeof setTimeout>;
    async function charger() {
      try {
        const r = await fetch("/api/moi/qr", { cache: "no-store" });
        if (!r.ok) throw new Error(r.status === 401 ? d.erreurs.non_connecte : d.erreurs.erreur_serveur);
        const { contenu, expireLe } = (await r.json()) as { contenu: string; expireLe: string };
        const image = await QRCode.toString(contenu, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
        if (annule) return;
        const fin = new Date(expireLe).getTime();
        setSvg(image); setContenuQr(contenu); setExpireLe(fin); setErreur(null);
        minuteur = setTimeout(charger, Math.max(5_000, fin - Date.now() - 15_000));
      } catch (e) {
        if (annule) return;
        setErreur(e instanceof Error && e.message ? e.message : d.erreurs.reseau);
        minuteur = setTimeout(charger, 10_000);
      }
    }
    charger();
    return () => { annule = true; clearTimeout(minuteur); };
  }, [d.erreurs]);

  useEffect(() => {
    const id = setInterval(() => setReste(Math.max(0, Math.round((expireLe - Date.now()) / 1000))), 1000);
    return () => clearInterval(id);
  }, [expireLe]);

  return (
    <div className="rounded-2xl bg-white p-5 text-center ring-1 ring-stone-200">
      <p className="mb-3 font-semibold">{d.qr.consigne}</p>
      <div className="mx-auto aspect-square w-full max-w-72" aria-label={d.qr.titre}
        dangerouslySetInnerHTML={svg ? { __html: svg } : undefined} />
      {essai && contenuQr && (
        <button className="mt-2 w-full rounded-xl bg-amber-300 px-4 py-3 font-semibold" onClick={() => montrerALaCaisse(contenuQr)}>{d.echange.montrerEssai}</button>
      )}
      {svg && reste > 0 && <p className="mt-2 text-sm text-stone-500">{t(d.qr.expireDans, { s: reste })}</p>}
      {erreur && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
      <p className="mt-3 text-xs text-stone-500">{d.qr.renouvele}</p>
      <p className="mt-1 text-xs text-stone-500">{d.qr.sansSmartphone}</p>
    </div>
  );
}
