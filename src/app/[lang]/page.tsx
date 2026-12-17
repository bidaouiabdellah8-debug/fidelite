import Link from "next/link";
import { dictionnaire, langueCourante } from "./dictionnaires";

export default async function Accueil() {
  const [d, lang] = await Promise.all([dictionnaire(), langueCourante()]);
  const espaces = [
    { href: `/${lang}/c/cafe-atlas`, titre: d.accueil.client, desc: d.accueil.clientDesc, pret: true },
    { href: `/${lang}/commercant`, titre: d.accueil.commercant, desc: d.accueil.commercantDesc, pret: false },
    { href: `/${lang}/admin`, titre: d.accueil.admin, desc: d.accueil.adminDesc, pret: false },
  ];
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <header className="mb-6 flex items-center justify-between">
        <span className="text-2xl font-bold text-teal-700">{d.app.nom}</span>
        <Link href={`/${d.langue.code}`} className="rounded-full border border-stone-300 px-3 py-1 text-sm">
          {d.langue.changer}
        </Link>
      </header>
      <h1 className="mb-2 text-xl font-semibold">{d.accueil.titre}</h1>
      <p className="mb-6 text-stone-600">{d.app.slogan}</p>
      <ul className="space-y-3">
        {espaces.map((e) => (
          <li key={e.href}>
            <Link href={e.href} className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200 active:bg-stone-100">
              <span className="block font-semibold">{e.titre}</span>
              <span className="block text-sm text-stone-600">{e.desc}</span>
              {!e.pret && <span className="mt-1 block text-xs text-amber-700">{d.accueil.bientot}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
