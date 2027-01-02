/** Page d'essai (MODE_ESSAI=1 seulement) : le client et la caisse côte à côte, avec de faux clients. */
import { desc, notInArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db, schema as s } from "@/db";
import { EMPLOYES_ESSAI, modeEssai } from "@/lib/essai";
import { sessionClient, sessionEmploye } from "@/lib/http";
import { langueCourante } from "../dictionnaires";
import { Essai } from "./essai";

async function Contenu() {
  const lang = await langueCourante();
  await connection(); // lu à la requête, pas pendant la construction
  if (!modeEssai()) notFound();
  const [client, employe] = await Promise.all([sessionClient(), sessionEmploye()]);
  // Commerces créés pendant l'essai depuis la console, le plus récent en premier.
  const nouveaux = await db().select({ nom: s.commercants.nom, slug: s.commercants.slug }).from(s.commercants)
    .where(notInArray(s.commercants.slug, EMPLOYES_ESSAI.map((e) => e.slug))).orderBy(desc(s.commercants.creeLe)).limit(3);
  return <Essai lang={lang} nouveaux={nouveaux} clientConnecte={client !== null} caisseConnectee={employe !== null} />;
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
