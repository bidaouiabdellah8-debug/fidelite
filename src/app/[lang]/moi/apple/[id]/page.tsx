/**
 * Carte à enregistrer dans Apple Wallet (l'app « Cartes »), sans abonnement Apple.
 * Depuis iOS 27, l'iPhone crée lui-même une carte à partir d'un QR :
 * https://support.apple.com/fr-fr/127821
 * On montre donc le code fixe (gain de points seulement), pas le QR qui change
 * toutes les 2 minutes. Rien n'est envoyé à un service extérieur.
 */
import Link from "next/link";
import QRCode from "qrcode";
import { Suspense } from "react";
import { db } from "@/db";
import { sessionClient } from "@/lib/http";
import { carteAppleWallet } from "@/services/cartes";
import { dictionnaire, langueCourante, t, type Dictionnaire, type Langue } from "../../../dictionnaires";

async function Contenu({ d, lang, params }: { d: Dictionnaire; lang: Langue; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await sessionClient();
  if (!session) return <p className="rounded-2xl bg-white p-5 ring-1 ring-stone-200">{d.moi.nonConnecte}</p>;
  const carte = await carteAppleWallet(db(), { clientId: session.client.id, carteId: id });
  if (!carte) return <p className="rounded-2xl bg-white p-5 ring-1 ring-stone-200">{d.apple.introuvable}</p>;
  const svg = await QRCode.toString(carte.qrFixe, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
  return (
    <>
      <div className="rounded-2xl bg-white p-5 text-center ring-1 ring-stone-200">
        <p className="text-xl font-semibold">{carte.commerce}</p>
        <p className="mb-2 text-sm text-stone-600">{d.apple.carte}</p>
        <div role="img" aria-label={t(d.apple.codeDe, { nom: carte.commerce })} className="mx-auto aspect-square w-full max-w-60"
          dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <ol className="mt-5 list-decimal space-y-2 ps-5">
        <li>{d.apple.etape1}</li>
        <li>{d.apple.etape2}</li>
        <li>{t(d.apple.etape3, { nom: carte.commerce })}</li>
      </ol>
      <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-stone-800 ring-1 ring-amber-200">{d.apple.limites}</p>
      <p className="mt-3 text-sm text-stone-600">{d.apple.compatibilite}</p>
      <Link href={`/${lang}/moi`} className="mt-5 block rounded-xl bg-stone-900 px-4 py-3 text-center font-semibold text-white">{d.apple.retour}</Link>
    </>
  );
}

export default async function Page({ params }: PageProps<"/[lang]/moi/apple/[id]">) {
  const [d, lang] = await Promise.all([dictionnaire(), langueCourante()]);
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <h1 className="mb-4 text-xl font-semibold">{d.apple.titre}</h1>
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Contenu d={d} lang={lang} params={params} />
      </Suspense>
    </main>
  );
}
