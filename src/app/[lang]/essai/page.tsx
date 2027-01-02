/** Page d'essai (MODE_ESSAI=1 seulement) : le client et la caisse côte à côte, avec de faux clients. */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { modeEssai } from "@/lib/essai";
import { sessionClient, sessionEmploye } from "@/lib/http";
import { langueCourante } from "../dictionnaires";
import { Essai } from "./essai";

async function Contenu() {
  const lang = await langueCourante();
  await connection(); // lu à la requête, pas pendant la construction
  if (!modeEssai()) notFound();
  const [client, employe] = await Promise.all([sessionClient(), sessionEmploye()]);
  return <Essai lang={lang} clientConnecte={client !== null} caisseConnectee={employe !== null} />;
}

export default function Page() {
  return (
    <main className="flex-1 p-4" dir="ltr">
      <Suspense fallback={<p className="text-stone-500">…</p>}>
        <Contenu />
      </Suspense>
    </main>
  );
}
