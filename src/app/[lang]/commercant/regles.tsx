"use client";
/** Règles de points (patron) : points par dirham, achat minimum, bonus de bienvenue, attente entre deux achats. */
import { useEffect, useState } from "react";
import { calculerPoints } from "@/lib/points";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

const CHAMPS = [
  { nom: "pointsParDirham", min: 0.1, max: 10, pas: 0.01 },
  { nom: "minimumAchatDh", min: 1, max: 200, pas: 1 },
  { nom: "bonusBienvenue", min: 0, max: 500, pas: 1 },
  { nom: "delaiEntreGainsMinutes", min: 1, max: 1440, pas: 1 },
] as const;
type Valeurs = Record<(typeof CHAMPS)[number]["nom"], string>;

export function ReglesPoints({ d }: { d: Pick<Dictionnaire, "regles" | "erreurs"> }) {
  const g = d.regles;
  const [v, setV] = useState<Valeurs | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  useEffect(() => {
    let fini = false;
    fetch("/api/regles", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!fini && j) setV(Object.fromEntries(CHAMPS.map((c) => [c.nom, String(j[c.nom])])) as Valeurs);
    }).catch(() => {});
    return () => { fini = true; };
  }, []);

  if (!v) return null;
  const n = (nom: keyof Valeurs) => Number(v[nom]);
  const exemple = calculerPoints(50, {
    mode: "montant", pointsParDirham: n("pointsParDirham"), pointsParVisite: 1, minimumAchatDh: 0, plafondTicketDh: 500,
  });

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null); setEnvoi(true);
    const r = await fetch("/api/regles", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.fromEntries(CHAMPS.map((c) => [c.nom, n(c.nom)]))),
    }).catch(() => null);
    setEnvoi(false);
    if (!r) return setMessage({ ok: false, texte: d.erreurs.reseau });
    setMessage(r.ok ? { ok: true, texte: g.enregistre } : { ok: false, texte: messageErreur(d.erreurs, await r.json().catch(() => null)) });
  }

  return (
    <form onSubmit={enregistrer} className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
      <h2 className="font-semibold">{g.titre}</h2>
      <p className="text-xs text-stone-500">{g.aide}</p>
      {CHAMPS.map((c) => (
        <label key={c.nom} className="flex items-center justify-between gap-3 text-sm">
          <span>{g[c.nom]}</span>
          <input type="number" inputMode="decimal" dir="ltr" required min={c.min} max={c.max} step={c.pas} value={v[c.nom]}
            onChange={(e) => { setMessage(null); setV({ ...v, [c.nom]: e.target.value }); }}
            className="w-24 shrink-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-center outline-none focus:border-teal-600" />
        </label>
      ))}
      {exemple.ok && <p className="rounded-lg bg-stone-100 p-3 text-sm">{t(g.exemple, { n: exemple.points })}</p>}
      <button className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={envoi}>{g.enregistrer}</button>
      {message && <p role={message.ok ? "status" : "alert"} className={`rounded-lg p-3 text-sm ${message.ok ? "bg-teal-50 text-teal-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
    </form>
  );
}
