import { dictionnaire } from "../dictionnaires";

export default async function Page() {
  const d = await dictionnaire();
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <h1 className="text-xl font-semibold">{d.accueil.commercant}</h1>
      <p className="mt-2 text-stone-600">{d.accueil.bientot}</p>
    </main>
  );
}
