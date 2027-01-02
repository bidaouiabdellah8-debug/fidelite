"use client";
/**
 * Bouton « Utiliser » d'une récompense : demande l'échange, affiche le QR à
 * usage unique (5 minutes) et attend que le serveur le scanne.
 */
import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { montrerALaCaisse } from "@/lib/essai";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

type Etat =
  | { etape: "repos" }
  | { etape: "qr"; echangeId: string; contenu: string; svg: string; expireLe: number; nom: string }
  | { etape: "fin"; texte: string; ok: boolean };

export function BoutonEchange({ recompenseId, nom, essai, d }: { recompenseId: string; nom: string; essai: boolean; d: Pick<Dictionnaire, "echange" | "erreurs"> }) {
  const router = useRouter();
  const e = d.echange;
  const [etat, setEtat] = useState<Etat>({ etape: "repos" });
  const [reste, setReste] = useState(0);
  const [attente, setAttente] = useState(false);

  async function demander() {
    setAttente(true);
    try {
      const r = await fetch("/api/echanges", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recompenseId }) });
      const j = await r.json().catch(() => null);
      if (!r.ok) return setEtat({ etape: "fin", ok: false, texte: messageErreur(d.erreurs, j) });
      const svg = await QRCode.toString(j.qr, { type: "svg", errorCorrectionLevel: "M", margin: 1 });
      setEtat({ etape: "qr", echangeId: j.echangeId, contenu: j.qr, svg, expireLe: new Date(j.expireLe).getTime(), nom });
    } catch {
      setEtat({ etape: "fin", ok: false, texte: d.erreurs.reseau });
    } finally {
      setAttente(false);
    }
  }

  // Pendant que le QR est affiché : compte à rebours et vérification toutes les 2 secondes.
  useEffect(() => {
    if (etat.etape !== "qr") return;
    const { echangeId, expireLe } = etat;
    const tic = setInterval(() => setReste(Math.max(0, Math.round((expireLe - Date.now()) / 1000))), 1000);
    const sonde = setInterval(async () => {
      const r = await fetch(`/api/echanges/${echangeId}`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const j = (await r.json()) as { statut: string; solde: number };
      if (j.statut === "valide") setEtat({ etape: "fin", ok: true, texte: `${e.servi} ${t(e.nouveauSolde, { n: j.solde })}` });
      else if (j.statut === "expire") setEtat({ etape: "fin", ok: false, texte: e.expire });
      else if (j.statut === "annule") setEtat({ etape: "fin", ok: false, texte: e.annule });
    }, 2000);
    return () => { clearInterval(tic); clearInterval(sonde); };
  }, [etat, e]);

  async function annuler() {
    if (etat.etape === "qr") await fetch(`/api/echanges/${etat.echangeId}/annuler`, { method: "POST" }).catch(() => null);
    setEtat({ etape: "repos" });
  }

  return (
    <>
      <button className="rounded-lg bg-white px-3 py-1 text-sm font-semibold text-teal-800 disabled:opacity-50" disabled={attente} onClick={demander}>
        {e.utiliser}
      </button>
      {etat.etape !== "repos" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-5" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center text-stone-900">
            {etat.etape === "qr" ? (
              <>
                <p className="text-lg font-semibold">{etat.nom}</p>
                <p className="mb-2 text-sm">{e.montrer}</p>
                <div className="mx-auto aspect-square w-full max-w-64" dangerouslySetInnerHTML={{ __html: etat.svg }} />
                {essai && (
                  <button className="mt-2 w-full rounded-xl bg-amber-300 px-4 py-2 font-semibold" onClick={() => montrerALaCaisse(etat.contenu)}>{d.echange.montrerEssai}</button>
                )}
                <p className="mt-2 text-sm text-stone-500">{t(e.valable, { s: reste })}</p>
                <p className="mt-1 text-xs text-stone-500">{e.pointsRetires}</p>
                <button className="mt-3 w-full rounded-xl border px-4 py-2" onClick={annuler}>{e.annuler}</button>
              </>
            ) : (
              <>
                <p className={`text-lg font-semibold ${etat.ok ? "text-teal-700" : "text-red-700"}`}>{etat.texte}</p>
                <button className="mt-4 w-full rounded-xl bg-stone-900 px-4 py-3 text-white" onClick={() => { setEtat({ etape: "repos" }); router.refresh(); }}>
                  {e.fermer}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
