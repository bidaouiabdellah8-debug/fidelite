"use client";
import { useState } from "react";
import { montrerALaCaisse } from "@/lib/essai";
import type { Dictionnaire } from "../dictionnaires";

/** Mode essai : envoie le QR à la caisse ouverte à côté, et dit si une caisse l'a reçu. */
export function BoutonEssai({ contenu, d }: { contenu: string; d: Pick<Dictionnaire, "echange"> }) {
  const [etat, setEtat] = useState<"repos" | "envoi" | "recu" | "absente">("repos");
  return (
    <div className="mt-2">
      <button type="button" className="w-full rounded-xl bg-amber-300 px-4 py-3 font-semibold active:bg-amber-400 disabled:opacity-50" disabled={etat === "envoi"}
        onClick={async () => { setEtat("envoi"); setEtat((await montrerALaCaisse(contenu)) ? "recu" : "absente"); }}>
        {d.echange.montrerEssai}
      </button>
      {etat === "recu" && <p role="status" className="mt-2 rounded-lg bg-teal-50 p-3 text-sm font-semibold text-teal-800">{d.echange.essaiRecu}</p>}
      {etat === "absente" && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{d.echange.essaiSansCaisse}</p>}
    </div>
  );
}
