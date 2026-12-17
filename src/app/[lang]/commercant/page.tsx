/** Espace commerçant : connexion par PIN, puis les actions autorisées selon le rôle. */
import { Suspense } from "react";
import { ACTIONS, peut, type Action } from "@/lib/droits";
import { sessionEmploye } from "@/lib/http";
import { BoutonDeconnexion } from "../../deconnexion";
import { dictionnaire, t, type Dictionnaire } from "../dictionnaires";
import { ConnexionEmploye } from "./connexion";

async function Espace({ d }: { d: Dictionnaire }) {
  const session = await sessionEmploye();
  if (!session) return <ConnexionEmploye d={{ commercant: d.commercant, erreurs: d.erreurs }} />;
  const { employe } = session;
  const actions = (Object.keys(ACTIONS) as Action[]).filter((a) => peut(employe.role, a));
  return (
    <>
      <p className="text-sm text-stone-500">{employe.commerceNom}</p>
      <p className="mb-4 text-lg font-semibold">
        {t(d.commercant.connecte, { nom: employe.nom, role: d.commercant[employe.role] })}
      </p>
      <h2 className="mb-2 font-semibold">{d.commercant.actions}</h2>
      <ul className="mb-2 grid grid-cols-2 gap-2">
        {actions.map((a) => (
          <li key={a} className="rounded-xl bg-white p-3 text-sm text-stone-500 ring-1 ring-stone-200">{d.commercant.a[a]}</li>
        ))}
      </ul>
      <p className="mb-6 text-xs text-amber-700">{d.commercant.semaine3}</p>
      <BoutonDeconnexion type="employe" texte={d.commercant.deconnexion} />
    </>
  );
}

export default async function Page() {
  const d = await dictionnaire();
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Espace d={d} />
      </Suspense>
    </main>
  );
}
