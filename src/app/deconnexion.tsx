"use client";
import { useRouter } from "next/navigation";

export function BoutonDeconnexion({ type, texte }: { type: "client" | "employe"; texte: string }) {
  const router = useRouter();
  return (
    <button
      className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-700"
      onClick={async () => {
        await fetch("/api/deconnexion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type }) });
        router.refresh();
      }}
    >
      {texte}
    </button>
  );
}
