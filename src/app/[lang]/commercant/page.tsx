/** Espace commerçant : connexion par PIN, puis l'écran de caisse (scanner, montant, opérations du jour). */
import Link from "next/link";
import { Suspense } from "react";
import { modeEssai } from "@/lib/essai";
import { sessionEmploye } from "@/lib/http";
import { BoutonDeconnexion } from "../../deconnexion";
import { dictionnaire, langueCourante, t, type Dictionnaire, type Langue } from "../dictionnaires";
import { ApparenceCarte } from "./apparence";
import { Caisse } from "./caisse";
import { Catalogue } from "./catalogue";
import { ConnexionEmploye } from "./connexion";
import { Equipe } from "./equipe";
import { Offres } from "./offres";
import { PositionBoutique } from "./position";
import { ReglesPoints } from "./regles";
import { Statistiques } from "./statistiques";

async function Espace({ d, lang }: { d: Dictionnaire; lang: Langue }) {
  const session = await sessionEmploye();
  if (!session) return <ConnexionEmploye d={{ commercant: d.commercant, erreurs: d.erreurs }} />;
  const { employe } = session;
  return (
    <>
      <p className="text-sm text-stone-500">{employe.commerceNom}</p>
      <p className="mb-4 text-lg font-semibold">
        {t(d.commercant.connecte, { nom: employe.nom, role: d.commercant[employe.role] })}
      </p>
      <div className="mb-8">
        <Caisse d={{ caisse: d.caisse, erreurs: d.erreurs }} patron={employe.role === "patron"} essai={modeEssai()} lang={lang} />
      </div>
      {employe.role === "patron" && (
        <>
          <Link href={`/${lang}/commercant/affiche`} className="mb-8 block rounded-xl border border-stone-300 bg-white px-4 py-3 text-center font-medium">
            {d.commercant.affiche}
          </Link>
          <div className="mb-8"><Statistiques d={{ stats: d.stats }} lang={lang} /></div>
          <div className="mb-8"><ApparenceCarte d={{ apparence: d.apparence, erreurs: d.erreurs, moi: d.moi }} lang={lang} /></div>
          <div className="mb-8"><ReglesPoints d={{ regles: d.regles, erreurs: d.erreurs }} /></div>
          <div className="mb-8"><Catalogue d={{ catalogue: d.catalogue, erreurs: d.erreurs }} /></div>
          <div className="mb-8"><Offres d={{ offres: d.offres, erreurs: d.erreurs }} lang={lang} /></div>
          <div className="mb-8"><Equipe d={{ equipe: d.equipe, commercant: d.commercant, erreurs: d.erreurs }} /></div>
          <div className="mb-8"><PositionBoutique d={{ boutique: d.boutique, erreurs: d.erreurs }} /></div>
        </>
      )}
      <BoutonDeconnexion type="employe" texte={d.commercant.deconnexion} />
    </>
  );
}

export default async function Page() {
  const [d, lang] = await Promise.all([dictionnaire(), langueCourante()]);
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Espace d={d} lang={lang} />
      </Suspense>
    </main>
  );
}
