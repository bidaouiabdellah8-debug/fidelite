/** Mon QR : le code personnel à montrer au comptoir. */
import { Suspense } from "react";
import { modeEssai } from "@/lib/essai";
import { sessionClient } from "@/lib/http";
import { dictionnaire, type Dictionnaire } from "../../dictionnaires";
import { QrClient } from "./qr-client";

async function Contenu({ d }: { d: Dictionnaire }) {
  const session = await sessionClient();
  if (!session) return <p className="rounded-2xl bg-white p-5 ring-1 ring-stone-200">{d.moi.nonConnecte}</p>;
  return <QrClient essai={modeEssai()} d={{ qr: d.qr, echange: d.echange, erreurs: d.erreurs }} />;
}

export default async function Page() {
  const d = await dictionnaire();
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <h1 className="mb-4 text-xl font-semibold">{d.qr.titre}</h1>
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Contenu d={d} />
      </Suspense>
    </main>
  );
}
