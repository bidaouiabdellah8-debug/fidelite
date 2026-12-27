"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const champ = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";
const MESSAGES: Record<string, string> = {
  identifiants_incorrects: "Identifiant ou mot de passe incorrect.",
  bloque: "Trop d'essais. Réessayez dans 15 minutes.",
};

export function ConnexionAdmin() {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);

  async function envoyer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setErreur(null); setAttente(true);
    const r = await fetch("/api/admin/connexion", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifiant: f.get("identifiant"), motDePasse: f.get("motDePasse") }),
    }).catch(() => null);
    setAttente(false);
    if (r?.ok) { router.refresh(); return; }
    const j = (await r?.json().catch(() => null)) as { erreur?: string } | null;
    setErreur(r ? MESSAGES[j?.erreur ?? ""] ?? "Connexion impossible." : "Pas de connexion internet.");
  }

  return (
    <form onSubmit={envoyer} className="max-w-sm space-y-3">
      <input name="identifiant" autoComplete="username" placeholder="Identifiant" className={champ} required />
      <input name="motDePasse" type="password" autoComplete="current-password" placeholder="Mot de passe" className={champ} required />
      {erreur && <p className="text-sm text-red-700">{erreur}</p>}
      <button disabled={attente} className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-60">Se connecter</button>
    </form>
  );
}
