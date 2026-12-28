"use client";
/** Catalogue des récompenses (patron) : ajouter, changer le prix ou le stock, activer / désactiver. */
import { useCallback, useEffect, useState } from "react";
import { messageErreur } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

type Recompense = { id: string; nom: string; nomAr: string | null; prixPoints: number; actif: boolean; stock: number | null };
const champ = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";

export function Catalogue({ d }: { d: Pick<Dictionnaire, "catalogue" | "erreurs"> }) {
  const c = d.catalogue;
  const [liste, setListe] = useState<Recompense[]>([]);
  const [nouvelle, setNouvelle] = useState({ nom: "", nomAr: "", prix: "", stock: "" });
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const r = await fetch("/api/recompenses", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setListe(((await r.json()) as { recompenses: Recompense[] }).recompenses);
  }, []);
  useEffect(() => {
    // Chargement initial depuis l'API (pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  async function envoyer(url: string, method: "POST" | "PUT", corps: unknown) {
    setErreur(null);
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
    if (!r) { setErreur(d.erreurs.reseau); return false; }
    if (!r.ok) { setErreur(messageErreur(d.erreurs, await r.json().catch(() => null))); return false; }
    void charger();
    return true;
  }

  const versCorps = (x: Recompense) => ({ nom: x.nom, nomAr: x.nomAr, prixPoints: x.prixPoints, actif: x.actif, stock: x.stock });

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{c.titre}</h2>
      <p className="text-xs text-stone-500">{c.conseil}</p>
      <ul className="space-y-2">
        {liste.map((x) => (
          <li key={x.id} className={`rounded-xl p-3 text-sm ring-1 ring-stone-200 ${x.actif ? "bg-white" : "bg-stone-100 text-stone-500"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{x.nom}{x.nomAr ? ` · ${x.nomAr}` : ""}</span>
              <button className="rounded-lg border px-2 py-1 text-xs" onClick={() => envoyer(`/api/recompenses/${x.id}`, "PUT", { ...versCorps(x), actif: !x.actif })}>
                {x.actif ? c.desactiver : c.activer}
              </button>
            </div>
            <form className="mt-2 flex items-center gap-2" dir="ltr" onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const stock = String(f.get("stock") ?? "").trim();
              void envoyer(`/api/recompenses/${x.id}`, "PUT", { ...versCorps(x), prixPoints: Number(f.get("prix")), stock: stock === "" ? null : Number(stock) });
            }}>
              <input name="prix" className={champ} inputMode="numeric" defaultValue={x.prixPoints} aria-label={c.prix} />
              <input name="stock" className={champ} inputMode="numeric" defaultValue={x.stock ?? ""} placeholder="∞" aria-label={c.stock} />
              <button className="rounded-lg bg-teal-700 px-3 py-2 text-white">{c.enregistrer}</button>
            </form>
          </li>
        ))}
      </ul>
      <form className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200" onSubmit={async (e) => {
        e.preventDefault();
        const ok = await envoyer("/api/recompenses", "POST", {
          nom: nouvelle.nom, nomAr: nouvelle.nomAr || null, prixPoints: Number(nouvelle.prix),
          stock: nouvelle.stock === "" ? null : Number(nouvelle.stock),
        });
        if (ok) setNouvelle({ nom: "", nomAr: "", prix: "", stock: "" });
      }}>
        <input className={champ} placeholder={c.nom} required value={nouvelle.nom} onChange={(e) => setNouvelle({ ...nouvelle, nom: e.target.value })} />
        <input className={champ} dir="rtl" placeholder={c.nomAr} value={nouvelle.nomAr} onChange={(e) => setNouvelle({ ...nouvelle, nomAr: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className={champ} inputMode="numeric" required placeholder={c.prix} value={nouvelle.prix} onChange={(e) => setNouvelle({ ...nouvelle, prix: e.target.value.replace(/\D/g, "") })} />
          <input className={champ} inputMode="numeric" placeholder={c.stock} value={nouvelle.stock} onChange={(e) => setNouvelle({ ...nouvelle, stock: e.target.value.replace(/\D/g, "") })} />
        </div>
        <button className="w-full rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">{c.ajouter}</button>
      </form>
      {erreur && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
    </section>
  );
}
