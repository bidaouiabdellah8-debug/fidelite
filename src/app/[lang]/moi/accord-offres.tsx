"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Bouton pour accepter ou refuser les offres d'un commerce (loi 09-08 : retrait gratuit et immédiat). */
export function AccordOffres({ carteId, accord, textes }: { carteId: string; accord: boolean; textes: { accepter: string; refuser: string } }) {
  const router = useRouter();
  const [attente, setAttente] = useState(false);
  return (
    <button
      disabled={attente}
      className={`mt-3 w-full rounded-lg px-3 py-2 text-sm ${accord ? "bg-white/15 text-white" : "bg-white font-semibold text-teal-800"}`}
      onClick={async () => {
        setAttente(true);
        await fetch(`/api/moi/cartes/${carteId}/offres`, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accord: !accord }),
        }).catch(() => null);
        router.refresh();
        setAttente(false);
      }}
    >
      {accord ? textes.refuser : textes.accepter}
    </button>
  );
}
