"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { messageErreur } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

/** Connexion employé : identifiant du commerce (mémorisé sur l'appareil) + PIN. */
export function ConnexionEmploye({ d }: { d: Pick<Dictionnaire, "commercant" | "erreurs"> }) {
  const router = useRouter();
  const refSlug = useRef<HTMLInputElement>(null);
  // Mémorisé sur l'appareil du commerce : le serveur n'a qu'à taper son PIN.
  useEffect(() => {
    const memorise = localStorage.getItem("fid_commerce");
    if (memorise && refSlug.current && !refSlug.current.value) refSlug.current.value = memorise;
  }, []);
  const [pin, setPin] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);
  const champ = "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-teal-600";

  return (
    <form
      className="space-y-3 rounded-2xl bg-white p-5 ring-1 ring-stone-200"
      onSubmit={async (e) => {
        e.preventDefault();
        const slug = (refSlug.current?.value ?? "").trim().toLowerCase();
        setErreur(null);
        setAttente(true);
        try {
          const r = await fetch("/api/employes/connexion", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ commerceSlug: slug, pin }),
          });
          const j = await r.json().catch(() => null);
          if (!r.ok) { setErreur(messageErreur(d.erreurs, j)); setPin(""); return; }
          localStorage.setItem("fid_commerce", slug);
          router.refresh();
        } catch {
          setErreur(d.erreurs.reseau);
        } finally {
          setAttente(false);
        }
      }}
    >
      <h2 className="text-lg font-semibold">{d.commercant.connexion}</h2>
      <label className="block">
        <span className="mb-1 block text-sm">{d.commercant.commerce}</span>
        <input className={champ} dir="ltr" autoCapitalize="none" required ref={refSlug} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm">{d.commercant.pin}</span>
        <input className={`${champ} text-center tracking-[0.5em]`} dir="ltr" type="password" inputMode="numeric" autoComplete="off"
          pattern="\d{4,6}" maxLength={6} required value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      </label>
      <button className="w-full rounded-xl bg-teal-700 px-4 py-3 text-lg font-semibold text-white disabled:opacity-50" disabled={attente || pin.length < 4}>
        {d.commercant.entrer}
      </button>
      {erreur && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
    </form>
  );
}
