"use client";
/** Offres du commerce (patron) : publier, voir celles en cours, retirer. */
import { useCallback, useEffect, useState } from "react";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

type Offre = { id: string; titre: string; titreAr: string | null; details: string | null; debutLe: string; finLe: string };
const champ = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";

/** Date du jour + n jours, au format AAAA-MM-JJ pour <input type="date">. */
const dansNJours = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export function Offres({ d, lang }: { d: Pick<Dictionnaire, "offres" | "erreurs">; lang: "fr" | "ar" }) {
  const o = d.offres;
  const [liste, setListe] = useState<Offre[]>([]);
  const [abonnes, setAbonnes] = useState<number | null>(null);
  const [titre, setTitre] = useState("");
  const [titreAr, setTitreAr] = useState("");
  const [details, setDetails] = useState("");
  const [fin, setFin] = useState(dansNJours(7));
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);

  const charger = useCallback(async () => {
    const r = await fetch("/api/offres", { cache: "no-store" }).catch(() => null);
    if (!r?.ok) return;
    const j = (await r.json()) as { offres: Offre[]; clientsQuiAcceptent: number };
    setListe(j.offres); setAbonnes(j.clientsQuiAcceptent);
  }, []);
  useEffect(() => {
    // Chargement initial depuis l'API (pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-MA", { day: "numeric", month: "long", timeZone: "Africa/Casablanca" });

  async function publier(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null); setAttente(true);
    try {
      // Fin de journée choisie, heure du Maroc (GMT depuis septembre 2026).
      const finLe = new Date(`${fin}T23:59:00Z`).toISOString();
      const r = await fetch("/api/offres", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ titre, titreAr: titreAr || undefined, details: details || undefined, finLe }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) { setErreur(messageErreur(d.erreurs, j)); return; }
      setTitre(""); setTitreAr(""); setDetails("");
      void charger();
    } catch {
      setErreur(d.erreurs.reseau);
    } finally {
      setAttente(false);
    }
  }

  async function retirer(id: string) {
    await fetch(`/api/offres/${id}/retirer`, { method: "POST" }).catch(() => null);
    void charger();
  }

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{o.gerer}</h2>
      {abonnes !== null && <p className="text-sm text-stone-600">{t(o.clientsQuiAcceptent, { n: abonnes })}</p>}
      {liste.length === 0 && <p className="text-sm text-stone-500">{o.aucune}</p>}
      <ul className="space-y-2">
        {liste.map((x) => (
          <li key={x.id} className="flex items-start justify-between gap-2 rounded-xl bg-amber-100 p-3 text-sm">
            <div>
              <p className="font-semibold">{lang === "ar" && x.titreAr ? x.titreAr : x.titre}</p>
              {x.details && <p>{x.details}</p>}
              <p className="text-xs text-stone-600">
                {new Date(x.debutLe) > new Date() ? `${t(o.aVenir, { date: date(x.debutLe) })} · ` : ""}{t(o.jusquau, { date: date(x.finLe) })}
              </p>
            </div>
            <button className="rounded-lg border border-red-300 px-2 py-1 text-red-700" onClick={() => retirer(x.id)}>{o.retirer}</button>
          </li>
        ))}
      </ul>
      <form onSubmit={publier} className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <p className="font-semibold">{o.nouvelle}</p>
        <input className={champ} placeholder={o.champTitre} maxLength={60} required minLength={3} value={titre} onChange={(e) => setTitre(e.target.value)} />
        <input className={champ} dir="rtl" placeholder={o.champTitreAr} maxLength={60} value={titreAr} onChange={(e) => setTitreAr(e.target.value)} />
        <textarea className={champ} placeholder={o.champDetails} maxLength={280} rows={2} value={details} onChange={(e) => setDetails(e.target.value)} />
        <label className="block text-sm">
          <span className="mb-1 block">{o.champFin}</span>
          <input className={champ} type="date" required min={dansNJours(0)} max={dansNJours(60)} value={fin} onChange={(e) => setFin(e.target.value)} />
        </label>
        <button className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={attente}>{o.publier}</button>
        <p className="text-xs text-stone-500">{o.promesse}</p>
        {erreur && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
      </form>
    </section>
  );
}
