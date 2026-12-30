/** Espace client : mes cartes, soldes, prochaine récompense et accès à mon QR. */
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { db } from "@/db";
import { configWallet } from "@/lib/google-wallet";
import { sessionClient } from "@/lib/http";
import { cartesDuClient } from "@/services/cartes";
import { BoutonDeconnexion } from "../../deconnexion";
import { AccordOffres } from "./accord-offres";
import { BoutonEchange } from "./echange";
import { MesDonnees } from "./mes-donnees";
import { dictionnaire, langueCourante, t, type Dictionnaire, type Langue } from "../dictionnaires";

async function Cartes({ d, lang }: { d: Dictionnaire; lang: Langue }) {
  const session = await sessionClient();
  if (!session) return <p className="rounded-2xl bg-white p-5 ring-1 ring-stone-200">{d.moi.nonConnecte}</p>;
  const cartes = await cartesDuClient(db(), session.client.id);
  // Le bouton n'apparaît que si Google Wallet est configuré sur le serveur.
  const wallet = configWallet() !== null;
  // Sur iPhone : la carte se crée dans Apple Wallet à partir du code fixe (iOS 27).
  const iphone = /iPhone/.test((await headers()).get("user-agent") ?? "");
  const nom = (r: { nom: string; nomAr: string | null }) => (lang === "ar" && r.nomAr ? r.nomAr : r.nom);
  return (
    <>
      {session.client.prenom && <p className="mb-3 text-stone-600">{t(d.moi.bonjour, { prenom: session.client.prenom })}</p>}
      <Link href={`/${lang}/moi/qr`} className="mb-4 block rounded-xl bg-stone-900 px-4 py-4 text-center text-lg font-semibold text-white">
        {d.qr.voir}
      </Link>
      {cartes.length === 0 && <p>{d.moi.aucune}</p>}
      <ul className="space-y-3">
        {cartes.map((c) => (
          <li key={c.carteId} className="rounded-2xl bg-teal-700 p-5 text-white shadow">
            <p className="text-sm opacity-80">{c.commerce.ville}</p>
            <p className="text-lg font-semibold">{c.commerce.nom}</p>
            <p className="my-2 text-3xl font-bold">{t(d.moi.solde, { n: c.solde })}</p>
            {c.disponibles.length > 0 && (
              <ul className="mt-2 space-y-2">
                {c.disponibles.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 rounded-xl bg-white/15 px-3 py-2 text-sm">
                    <span>{nom(r)} · {t(d.commerce.points, { n: r.prixPoints })}</span>
                    <BoutonEchange recompenseId={r.id} nom={nom(r)} d={{ echange: d.echange, erreurs: d.erreurs }} />
                  </li>
                ))}
              </ul>
            )}
            {c.prochaine && (
              <>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/30">
                  <div className="h-full bg-white" style={{ width: `${Math.min(100, (c.solde / c.prochaine.prixPoints) * 100)}%` }} />
                </div>
                <p className="mt-1 text-sm">{t(d.moi.manque, { n: c.prochaine.manque, nom: nom(c.prochaine) })}</p>
              </>
            )}
            {c.offres.map((o) => (
              <div key={o.id} className="mt-3 rounded-xl bg-amber-300 p-3 text-stone-900">
                <p className="font-semibold">{lang === "ar" && o.titreAr ? o.titreAr : o.titre}</p>
                {(o.details || o.detailsAr) && <p className="text-sm">{lang === "ar" && o.detailsAr ? o.detailsAr : o.details}</p>}
                <p className="mt-1 text-xs">
                  {t(d.offres.jusquau, { date: o.finLe.toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-MA", { day: "numeric", month: "long", timeZone: "Africa/Casablanca" }) })}
                </p>
              </div>
            ))}
            <AccordOffres carteId={c.carteId} accord={c.accordOffres} textes={{ accepter: d.offres.accepter, refuser: d.offres.refuser }} />
            {iphone && (
              <div className="mt-3">
                {/* Lien simple : pas de préchargement, le code fixe n'est créé qu'à l'ouverture. */}
                <a href={`/${lang}/moi/apple/${c.carteId}`} className="block rounded-full bg-black px-4 py-3 text-center font-medium text-white">
                  {d.apple.bouton}
                </a>
              </div>
            )}
            {wallet && !iphone && (
              <div className="mt-3">
                {/* Lien simple (pas de JavaScript) : le serveur redirige vers Google. */}
                <a href={`/api/moi/cartes/${c.carteId}/wallet`} className="block rounded-full bg-black px-4 py-3 text-center font-medium text-white">
                  {d.moi.ajouterWallet}
                </a>
                <p className="mt-1 text-xs opacity-80">{d.moi.walletAide}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-6"><BoutonDeconnexion type="client" texte={d.moi.deconnexion} /></div>
      <MesDonnees textes={d.donnees} />
    </>
  );
}

export default async function Page() {
  const [d, lang] = await Promise.all([dictionnaire(), langueCourante()]);
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <h1 className="mb-4 text-xl font-semibold">{d.moi.titre}</h1>
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Cartes d={d} lang={lang} />
      </Suspense>
    </main>
  );
}
