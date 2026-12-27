/**
 * Console administrateur (semaine 6), réservée à l'équipe de la plateforme.
 * En français seulement : elle ne sert qu'en interne, pas aux commerçants ni aux clients.
 */
import { Suspense } from "react";
import { sessionAdmin } from "@/lib/http";
import { Console } from "./console";
import { ConnexionAdmin } from "./connexion";

async function Contenu() {
  const session = await sessionAdmin();
  return session ? <Console nom={session.admin.nom} /> : <ConnexionAdmin />;
}

export default function Page() {
  return (
    <main lang="fr" dir="ltr" className="mx-auto w-full max-w-3xl flex-1 p-5">
      <h1 className="mb-4 text-xl font-semibold">Console administrateur</h1>
      <Suspense fallback={<p className="text-stone-500">Chargement…</p>}>
        <Contenu />
      </Suspense>
    </main>
  );
}
