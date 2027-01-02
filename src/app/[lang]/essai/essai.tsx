"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CLIENTS_ESSAI, EMPLOYES_ESSAI } from "@/lib/essai";

async function poster(url: string, corps: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  if (!r.ok) throw new Error(url);
  return r.json();
}

const bouton = "w-full rounded-xl bg-white px-3 py-2 text-left text-sm ring-1 ring-stone-200 hover:bg-stone-100 disabled:opacity-50";

type Nouveau = { nom: string; slug: string };

export function Essai({ lang, nouveaux, clientConnecte, caisseConnectee }: { lang: "fr" | "ar"; nouveaux: Nouveau[]; clientConnecte: boolean; caisseConnectee: boolean }) {
  const [client, setClient] = useState({ url: `/${lang}/moi`, n: 0 });
  const [caisse, setCaisse] = useState({ url: `/${lang}/commercant`, n: 0 });
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState(false);

  async function faire(action: () => Promise<void>) {
    setAttente(true); setErreur(false);
    try { await action(); } catch { setErreur(true); } finally { setAttente(false); }
  }

  // Même chemin qu'un vrai client : demander un code, puis le valider.
  const entrerClient = (telephone: string) => faire(async () => {
    const { codeEssai } = await poster("/api/auth/code", { telephone, langue: lang });
    await poster("/api/auth/verifier", { telephone, code: codeEssai });
    setClient((c) => ({ url: `/${lang}/moi`, n: c.n + 1 }));
  });
  const entrerEmploye = (slug: string, pin: string) => faire(async () => {
    await poster("/api/employes/connexion", { commerceSlug: slug, pin });
    setCaisse((c) => ({ url: `/${lang}/commercant`, n: c.n + 1 }));
  });

  // Commerce créé dans la console : écran de connexion avec son identifiant déjà rempli, il reste le PIN à taper.
  const ouvrirCaisse = (slug: string) => faire(async () => {
    await poster("/api/deconnexion", { type: "employe" });
    localStorage.setItem("fid_commerce", slug);
    setCaisse((c) => ({ url: `/${lang}/commercant`, n: c.n + 1 }));
  });
  // De retour de la console (autre onglet) : afficher le commerce qui vient d'être créé.
  const router = useRouter();
  useEffect(() => {
    const actualiser = () => router.refresh();
    window.addEventListener("focus", actualiser);
    return () => window.removeEventListener("focus", actualiser);
  }, [router]);

  // Première visite : Omar et Karim entrent tout seuls, pour que la caisse soit déjà ouverte.
  const premiere = useRef(true);
  useEffect(() => {
    if (!premiere.current) return;
    premiere.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!clientConnecte) void entrerClient(CLIENTS_ESSAI[0].telephone);
    if (!caisseConnectee) void entrerEmploye(EMPLOYES_ESSAI[0].slug, EMPLOYES_ESSAI[0].pin);
  });

  return (
    <div className="mx-auto max-w-6xl">
      <p className="mb-4 rounded-xl bg-amber-100 p-3 text-sm text-amber-900">
        <strong>Mode essai.</strong> Tous les clients et commerces sont faux. Aucun SMS n&apos;est envoyé : les codes s&apos;affichent à l&apos;écran.
      </p>
      <ol className="mb-5 list-decimal space-y-1 pl-5 text-sm">
        <li>Omar est déjà à gauche et Karim à la caisse, à droite. Vous pouvez en choisir d&apos;autres.</li>
        <li>Chez le client, ouvrez « Afficher mon QR », puis appuyez sur « Montrer à la caisse » : cela remplace la caméra.</li>
        <li>À la caisse, tapez le montant et validez. Les points arrivent chez le client.</li>
        <li>Pour une récompense, appuyez sur « Utiliser » chez le client, puis sur « Montrer à la caisse ».</li>
      </ol>
      {erreur && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">Connexion impossible. Attendez un peu puis réessayez.</p>}
      <div className="grid gap-5 md:grid-cols-2">
        <section>
          <h1 className="mb-2 font-semibold">Téléphone du client</h1>
          <div className="mb-3 space-y-2">
            {CLIENTS_ESSAI.map((c) => (
              <button key={c.telephone} className={bouton} disabled={attente} onClick={() => entrerClient(c.telephone)}>
                <span className="font-semibold">{c.prenom}</span> · {c.situation}
              </button>
            ))}
            {nouveaux.map((n) => (
              <button key={n.slug} className={bouton} disabled={attente} onClick={() => setClient((c) => ({ url: `/${lang}/c/${n.slug}`, n: c.n + 1 }))}>
                <span className="font-semibold">Nouveau client</span> · s&apos;inscrire chez {n.nom}
              </button>
            ))}
            <button className={bouton} disabled={attente} onClick={() => setClient((c) => ({ url: `/${lang}/c/cafe-atlas`, n: c.n + 1 }))}>
              <span className="font-semibold">Nouveau client</span> · s&apos;inscrire au Café Atlas avec un numéro inventé
            </button>
          </div>
          <iframe key={client.n} src={client.url} title="Client" className="h-[760px] w-full rounded-3xl border-4 border-stone-800 bg-white" />
        </section>
        <section>
          <h1 className="mb-2 font-semibold">Caisse du commerce</h1>
          <div className="mb-3 space-y-2">
            {EMPLOYES_ESSAI.map((e) => (
              <button key={e.nom} className={bouton} disabled={attente} onClick={() => entrerEmploye(e.slug, e.pin)}>
                <span className="font-semibold">{e.nom}</span> · PIN {e.pin}
              </button>
            ))}
            {nouveaux.map((n) => (
              <button key={n.slug} className={bouton} disabled={attente} onClick={() => ouvrirCaisse(n.slug)}>
                <span className="font-semibold">{n.nom}</span> · votre nouveau commerce, tapez le PIN choisi
              </button>
            ))}
            <a href={`/${lang}/admin`} target="_blank" rel="noreferrer" className={`${bouton} block`}>
              <span className="font-semibold">Votre console administrateur</span> · pour créer un commerce (identifiant abdo, mot de passe essai-welfa-2027)
            </a>
          </div>
          <iframe key={caisse.n} src={caisse.url} title="Caisse" allow="camera" className="h-[760px] w-full rounded-3xl border-4 border-stone-800 bg-white" />
        </section>
      </div>
    </div>
  );
}
