"use client";
/** Équipe (patron) : ajouter un serveur avec son PIN, ou retirer son accès. */
import { useCallback, useEffect, useState } from "react";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

type Membre = { id: string; nom: string; role: "patron" | "serveur" };
const champ = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";

export function Equipe({ d }: { d: Pick<Dictionnaire, "equipe" | "commercant" | "erreurs"> }) {
  const q = d.equipe;
  const [liste, setListe] = useState<Membre[]>([]);
  const [nom, setNom] = useState("");
  const [pin, setPin] = useState("");
  const [aRetirer, setARetirer] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  const charger = useCallback(async () => {
    const r = await fetch("/api/employes", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setListe(((await r.json()) as { employes: Membre[] }).employes);
  }, []);
  useEffect(() => {
    // Chargement initial depuis l'API (pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  async function envoyer(url: string, corps: unknown, succes: string) {
    setMessage(null);
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
    if (!r) { setMessage({ ok: false, texte: d.erreurs.reseau }); return false; }
    if (!r.ok) { setMessage({ ok: false, texte: messageErreur(d.erreurs, await r.json().catch(() => null)) }); return false; }
    setMessage({ ok: true, texte: succes });
    void charger();
    return true;
  }

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{q.titre}</h2>
      <p className="text-xs text-stone-500">{q.aide}</p>
      <ul className="divide-y divide-stone-200 rounded-2xl bg-white ring-1 ring-stone-200">
        {liste.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 p-3 text-sm">
            <span><span className="font-semibold">{m.nom}</span> · {d.commercant[m.role]}</span>
            {m.role === "serveur" && (aRetirer === m.id ? (
              <span className="flex gap-1">
                <button type="button" className="rounded-lg bg-red-600 px-2 py-1 text-white" onClick={() => { setARetirer(null); void envoyer(`/api/employes/${m.id}/retirer`, {}, t(q.retire, { nom: m.nom })); }}>{q.oui}</button>
                <button type="button" className="rounded-lg border px-2 py-1" onClick={() => setARetirer(null)}>{q.non}</button>
              </span>
            ) : (
              <button type="button" className="rounded-lg border border-red-300 px-2 py-1 text-red-700" onClick={() => setARetirer(m.id)}>{q.retirer}</button>
            ))}
          </li>
        ))}
      </ul>
      <form className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200" onSubmit={async (e) => {
        e.preventDefault();
        if (await envoyer("/api/employes", { nom, pin }, t(q.ajoute, { nom }))) { setNom(""); setPin(""); }
      }}>
        <input className={champ} placeholder={q.nom} required minLength={2} maxLength={80} value={nom} onChange={(e) => setNom(e.target.value)} />
        <input className={champ} dir="ltr" placeholder={q.pin} required inputMode="numeric" autoComplete="off" pattern="\d{4,6}" maxLength={6}
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
        <button className="w-full rounded-xl bg-teal-700 px-4 py-2 font-semibold text-white">{q.ajouter}</button>
      </form>
      {message && <p role={message.ok ? "status" : "alert"} className={`rounded-lg p-3 text-sm ${message.ok ? "bg-teal-50 text-teal-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
    </section>
  );
}
