"use client";
/** « Mes données » : télécharger ses données ou supprimer son compte (loi 09-08). */
import { useRouter } from "next/navigation";
import { useState } from "react";

type Textes = { titre: string; telecharger: string; supprimer: string; confirmer: string; oui: string; non: string };

export function MesDonnees({ textes }: { textes: Textes }) {
  const router = useRouter();
  const [demande, setDemande] = useState(false);
  const [attente, setAttente] = useState(false);
  return (
    <section className="mt-6 space-y-2 rounded-2xl bg-white p-4 text-sm ring-1 ring-stone-200">
      <h2 className="font-semibold">{textes.titre}</h2>
      {/* Téléchargement d'un fichier, pas une page : un lien simple est voulu. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/api/moi/donnees" download className="block rounded-lg border border-stone-300 px-3 py-2 text-center">{textes.telecharger}</a>
      {!demande ? (
        <button className="w-full rounded-lg border border-red-300 px-3 py-2 text-red-700" onClick={() => setDemande(true)}>{textes.supprimer}</button>
      ) : (
        <div className="space-y-2 rounded-lg bg-red-50 p-3">
          <p className="text-red-800">{textes.confirmer}</p>
          <div className="flex gap-2">
            <button disabled={attente} className="flex-1 rounded-lg bg-red-600 px-3 py-2 font-semibold text-white disabled:opacity-60" onClick={async () => {
              setAttente(true);
              const r = await fetch("/api/moi/supprimer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmer: true }) }).catch(() => null);
              setAttente(false);
              if (r?.ok) router.refresh();
            }}>{textes.oui}</button>
            <button className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2" onClick={() => setDemande(false)}>{textes.non}</button>
          </div>
        </div>
      )}
    </section>
  );
}
