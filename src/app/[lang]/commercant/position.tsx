"use client";
/** Le patron enregistre l'adresse et la position GPS de sa boutique (pour la future carte Wallet). */
import { useEffect, useState } from "react";
import { messageErreur } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

const champ = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";

export function PositionBoutique({ d }: { d: Pick<Dictionnaire, "boutique" | "erreurs"> }) {
  const b = d.boutique;
  const [adresse, setAdresse] = useState("");
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  useEffect(() => {
    let fini = false;
    fetch("/api/boutique", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (fini || !j) return;
      setAdresse(j.adresse ?? ""); setLat(j.latitude?.toString() ?? ""); setLon(j.longitude?.toString() ?? "");
    }).catch(() => {});
    return () => { fini = true; };
  }, []);

  function maPosition() {
    setMessage(null);
    navigator.geolocation?.getCurrentPosition(
      (p) => { setLat(p.coords.latitude.toFixed(5)); setLon(p.coords.longitude.toFixed(5)); },
      () => setMessage({ ok: false, texte: b.gpsRefuse }),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const r = await fetch("/api/boutique", {
      method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ adresse, latitude: Number(lat.replace(",", ".")), longitude: Number(lon.replace(",", ".")) }),
    }).catch(() => null);
    if (!r) return setMessage({ ok: false, texte: d.erreurs.reseau });
    setMessage(r.ok ? { ok: true, texte: b.enregistre } : { ok: false, texte: messageErreur(d.erreurs, await r.json().catch(() => null)) });
  }

  const pret = lat !== "" && lon !== "";
  return (
    <form onSubmit={enregistrer} className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
      <p className="font-semibold">{b.titre}</p>
      <p className="text-xs text-stone-500">{b.pourquoi}</p>
      <input className={champ} placeholder={b.adresse} maxLength={200} value={adresse} onChange={(e) => setAdresse(e.target.value)} />
      <div className="grid grid-cols-2 gap-2" dir="ltr">
        <input className={champ} inputMode="decimal" placeholder={b.latitude} value={lat} onChange={(e) => setLat(e.target.value)} />
        <input className={champ} inputMode="decimal" placeholder={b.longitude} value={lon} onChange={(e) => setLon(e.target.value)} />
      </div>
      {!pret && <p className="text-xs text-amber-700">{b.nonDefinie}</p>}
      <button type="button" className="w-full rounded-xl border border-teal-700 px-3 py-2 text-teal-800" onClick={maPosition}>{b.maPosition}</button>
      {pret && (
        <a className="block text-center text-sm text-teal-800 underline" target="_blank" rel="noreferrer"
          href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=18/${lat}/${lon}`}>{b.verifier}</a>
      )}
      <button className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-50" disabled={!pret}>{b.enregistrer}</button>
      {message && <p role="status" className={`rounded-lg p-3 text-sm ${message.ok ? "bg-teal-50 text-teal-800" : "bg-red-50 text-red-700"}`}>{message.texte}</p>}
    </form>
  );
}
