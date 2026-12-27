"use client";
/** Console : tableau de bord, alertes de fraude, commerces (créer, suspendre, formule), journal. */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type Tableau = {
  commerces: { essai: number; actifs: number; suspendus: number }; clients: number; cartes: number; gainsAujourdhui: number;
  trenteJours: { gains: number; points: number; echanges: number }; alertesOuvertes: number;
};
type Commerce = {
  id: string; nom: string; slug: string; ville: string; quartier: string | null; type: string; formule: string; statut: string;
  clients: number; gains30j: number; derniereActivite: string | null; alertes: number;
};
type Alerte = {
  id: string; type: string; jour: string; details: Record<string, unknown>; conclusion: string | null;
  commerce: string | null; employe: string | null; telephone: string | null;
};
type Ligne = { id: number; acteur: string; action: string; cible: string | null; creeLe: string };

const champ = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 outline-none focus:border-teal-600";
const FORMULES = { decouverte: "Découverte (gratuit)", standard: "Standard", pro: "Pro" } as const;
const STATUTS = { essai: "Essai", actif: "Actif", suspendu: "Suspendu" } as const;
const ERREURS: Record<string, string> = {
  slug_pris: "Cette adresse (slug) est déjà prise.",
  commerce_invalide: "Vérifiez le champ",
  requete_invalide: "Formulaire incomplet : nom, adresse, ville, patron et PIN (4 à 6 chiffres).",
};
const date = (iso: string) => new Date(iso).toLocaleString("fr-MA", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca" });

/** Une phrase lisible pour chaque règle de fraude. */
function decrire(a: Alerte): string {
  const d = a.details as Record<string, number | string | string[]>;
  switch (a.type) {
    case "gains_repetes": return `${d.gains} gains le même jour (${d.points} points) pour le client ${a.telephone ?? "?"}`;
    case "gain_nuit": return `Gain à ${d.heure} (${d.points} points) pour le client ${a.telephone ?? "?"}`;
    case "employe_genereux": return `${d.employe} a donné ${d.points} points en ${d.jours} jours (${d.gains} passages), ses collègues ${d.moyenneAutres} en moyenne`;
    case "echanges_multi_commerces": return `Le client ${a.telephone ?? "?"} a échangé dans ${d.commerces} commerces en 24 h : ${(d.noms as string[]).join(", ")}`;
    default: return a.type;
  }
}
const TITRES: Record<string, string> = {
  gains_repetes: "Gains répétés", gain_nuit: "Gain de nuit", employe_genereux: "Employé très généreux", echanges_multi_commerces: "Échanges dans plusieurs commerces",
};

export function Console({ nom }: { nom: string }) {
  const router = useRouter();
  const [tableau, setTableau] = useState<Tableau | null>(null);
  const [commerces, setCommerces] = useState<Commerce[]>([]);
  const [alertes, setAlertes] = useState<Alerte[]>([]);
  const [journal, setJournal] = useState<Ligne[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [cree, setCree] = useState<string | null>(null);

  const charger = useCallback(async () => {
    const lire = (u: string) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [t, c, a, j] = await Promise.all([lire("/api/admin/tableau"), lire("/api/admin/commerces"), lire("/api/admin/alertes"), lire("/api/admin/journal")]);
    if (!t) { router.refresh(); return; } // session expirée : retour à la connexion
    setTableau(t); setCommerces(c ?? []); setAlertes(a ?? []); setJournal(j ?? []);
  }, [router]);
  useEffect(() => {
    // Chargement initial depuis l'API (pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void charger();
  }, [charger]);

  async function envoyer(url: string, method: string, corps?: unknown) {
    setErreur(null);
    const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: corps ? JSON.stringify(corps) : undefined }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { erreur?: string; champ?: string; slug?: string } | null;
    if (!r?.ok) {
      setErreur(r ? `${ERREURS[j?.erreur ?? ""] ?? "Action impossible."}${j?.champ ? ` « ${j.champ} ».` : ""}` : "Pas de connexion internet.");
      return null;
    }
    void charger();
    return j;
  }

  async function creer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const corps = Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== ""));
    const r = await envoyer("/api/admin/commerces", "POST", corps);
    if (r?.slug) { setCree(r.slug); form.reset(); }
  }

  function suspendre(c: Commerce) {
    const statut = c.statut === "suspendu" ? "actif" : "suspendu";
    if (statut === "suspendu" && !window.confirm(`Suspendre ${c.nom} ? Ses caisses seront fermées tout de suite.`)) return;
    void envoyer(`/api/admin/commerces/${c.id}`, "PATCH", { statut });
  }

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between">
        <p className="text-stone-600">Connecté : {nom}</p>
        <button className="rounded-lg border border-stone-300 px-3 py-1 text-sm" onClick={async () => {
          await fetch("/api/deconnexion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "admin" }) });
          router.refresh();
        }}>Se déconnecter</button>
      </div>
      {erreur && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{erreur}</p>}

      {tableau && (
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tuile titre="Commerces actifs" valeur={tableau.commerces.actifs} aide={`${tableau.commerces.essai} en essai · ${tableau.commerces.suspendus} suspendus`} />
          <Tuile titre="Clients" valeur={tableau.clients} aide={`${tableau.cartes} cartes`} />
          <Tuile titre="Gains aujourd'hui" valeur={tableau.gainsAujourdhui} aide={`${tableau.trenteJours.gains} en 30 jours`} />
          <Tuile titre="Alertes à vérifier" valeur={tableau.alertesOuvertes} aide={`${tableau.trenteJours.echanges} échanges en 30 jours`} alerte={tableau.alertesOuvertes > 0} />
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Alertes de fraude</h2>
          <button className="rounded-lg border border-stone-300 px-3 py-1 text-sm" onClick={() => envoyer("/api/admin/alertes", "POST")}>Relancer la détection</button>
        </div>
        {alertes.length === 0 && <p className="text-sm text-stone-500">Aucune alerte à vérifier.</p>}
        <ul className="space-y-2">
          {alertes.map((a) => (
            <li key={a.id} className="rounded-xl bg-amber-50 p-3 text-sm">
              <p className="font-semibold">{TITRES[a.type] ?? a.type} · {a.commerce ?? "plusieurs commerces"} · {a.jour}</p>
              <p>{decrire(a)}</p>
              <div className="mt-2 flex gap-2">
                <button className="rounded-lg border border-stone-300 bg-white px-2 py-1" onClick={() => envoyer(`/api/admin/alertes/${a.id}`, "POST", { conclusion: "normal" })}>Normal</button>
                <button className="rounded-lg border border-red-300 bg-white px-2 py-1 text-red-700" onClick={() => envoyer(`/api/admin/alertes/${a.id}`, "POST", { conclusion: "fraude" })}>Fraude</button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Commerces</h2>
        <div className="overflow-x-auto rounded-xl bg-white">
          <table className="w-full text-sm">
            <thead className="text-left text-stone-500">
              <tr><th className="p-2">Commerce</th><th className="p-2">Clients</th><th className="p-2">Gains 30 j</th><th className="p-2">Dernière activité</th><th className="p-2">Formule</th><th className="p-2">Statut</th></tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {commerces.map((c) => (
                <tr key={c.id}>
                  <td className="p-2">
                    <p className="font-medium">{c.nom}{c.alertes > 0 && <span className="ml-1 rounded bg-amber-200 px-1 text-xs">{c.alertes} alerte(s)</span>}</p>
                    <p className="text-xs text-stone-500">/c/{c.slug} · {c.ville}{c.quartier ? `, ${c.quartier}` : ""}</p>
                  </td>
                  <td className="p-2 tabular-nums">{c.clients}</td>
                  <td className="p-2 tabular-nums">{c.gains30j}</td>
                  <td className="p-2 text-xs">{c.derniereActivite ? date(c.derniereActivite) : "Jamais"}</td>
                  <td className="p-2">
                    <select aria-label={`Formule de ${c.nom}`} value={c.formule} className="rounded border border-stone-300 bg-white px-1 py-0.5"
                      onChange={(e) => envoyer(`/api/admin/commerces/${c.id}`, "PATCH", { formule: e.target.value })}>
                      {Object.entries(FORMULES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </td>
                  <td className="p-2">
                    <span className={c.statut === "suspendu" ? "text-red-700" : ""}>{STATUTS[c.statut as keyof typeof STATUTS] ?? c.statut}</span>
                    <button className="ml-2 rounded border border-stone-300 px-1 text-xs" onClick={() => suspendre(c)}>
                      {c.statut === "suspendu" ? "Réactiver" : "Suspendre"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <details className="rounded-xl bg-white p-3">
          <summary className="cursor-pointer font-medium">Ajouter un commerce</summary>
          <form onSubmit={creer} className="mt-3 grid gap-2 sm:grid-cols-2">
            <input name="nom" placeholder="Nom (ex. Café Atlas)" className={champ} required />
            <input name="slug" placeholder="Adresse : cafe-atlas" pattern="[a-z0-9]+(-[a-z0-9]+)*" className={champ} required />
            <input name="ville" placeholder="Ville" className={champ} required />
            <input name="quartier" placeholder="Quartier (facultatif)" className={champ} />
            <select name="type" className={champ} defaultValue="cafe">
              {["cafe", "snack", "restaurant", "boulangerie", "coiffeur", "lavage_auto", "boutique", "autre"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select name="formule" className={champ} defaultValue="decouverte">
              {Object.entries(FORMULES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input name="telephone" placeholder="Téléphone du commerce (facultatif)" className={champ} />
            <input name="patronNom" placeholder="Nom du patron" className={champ} required />
            <input name="patronPin" placeholder="PIN du patron (4 à 6 chiffres)" inputMode="numeric" pattern="\d{4,6}" className={champ} required />
            <button className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white">Créer</button>
          </form>
          {cree && <p className="mt-2 text-sm text-teal-800">Commerce créé. Page d&apos;inscription des clients : /c/{cree}</p>}
        </details>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Journal</h2>
        <ul className="max-h-80 divide-y divide-stone-100 overflow-y-auto rounded-xl bg-white text-xs">
          {journal.map((l) => (
            <li key={l.id} className="flex gap-2 px-3 py-1.5">
              <span className="shrink-0 text-stone-500">{date(l.creeLe)}</span>
              <span className="font-medium">{l.action}</span>
              <span className="truncate text-stone-500">{l.acteur} → {l.cible ?? ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Tuile({ titre, valeur, aide, alerte }: { titre: string; valeur: number; aide?: string; alerte?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${alerte ? "bg-amber-100" : "bg-white"}`}>
      <p className="text-xs text-stone-500">{titre}</p>
      <p className="text-2xl font-semibold tabular-nums">{valeur.toLocaleString("fr-MA")}</p>
      {aide && <p className="text-xs text-stone-500">{aide}</p>}
    </div>
  );
}
