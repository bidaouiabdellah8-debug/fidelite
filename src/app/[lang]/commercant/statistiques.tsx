"use client";
/** Statistiques du commerce (patron) : clients, retours, visites par jour, employés, récompenses. */
import { useEffect, useState } from "react";
import { t } from "@/lib/texte";
import type { Statistiques as Stats } from "@/services/statistiques";
import type { Dictionnaire } from "../dictionnaires";

const PERIODES = [7, 30, 90] as const;

export function Statistiques({ d, lang }: { d: Pick<Dictionnaire, "stats">; lang: "fr" | "ar" }) {
  const x = d.stats;
  const [jours, setJours] = useState<(typeof PERIODES)[number]>(30);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    let actif = true;
    fetch(`/api/statistiques?jours=${jours}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Stats | null) => { if (actif && j) setStats(j); })
      .catch(() => {});
    return () => { actif = false; };
  }, [jours]);

  const nombre = (n: number) => n.toLocaleString(lang === "ar" ? "ar-MA" : "fr-MA");
  const max = Math.max(1, ...(stats?.parJour.map((j) => j.visites) ?? [1]));

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{x.titre}</h2>
        <div className="flex gap-1 text-sm">
          {PERIODES.map((p) => (
            <button key={p} onClick={() => setJours(p)}
              className={`rounded-lg px-2 py-1 ${p === jours ? "bg-teal-700 text-white" : "border border-stone-300"}`}>
              {t(x.periode, { n: p })}
            </button>
          ))}
        </div>
      </div>

      {!stats ? <p className="text-sm text-stone-500">{x.chargement}</p> : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Tuile titre={x.inscrits} valeur={nombre(stats.clientsInscrits)} aide={`+${nombre(stats.nouveauxClients)} ${x.nouveaux.toLowerCase()}`} />
            <Tuile titre={x.tauxRetour} valeur={`${stats.tauxRetour} %`}
              aide={t(x.tauxRetourAide, { revenus: nombre(stats.clientsRevenus), actifs: nombre(stats.clientsActifs) })} />
            <Tuile titre={x.visites} valeur={nombre(stats.visites)} />
            <Tuile titre={x.recompensesServies} valeur={nombre(stats.recompensesServies)} />
            <Tuile titre={x.pointsDonnes} valeur={nombre(stats.pointsDonnes)}
              aide={stats.chiffreDh ? `${x.chiffre} : ${t(x.dh, { n: nombre(Math.round(stats.chiffreDh)) })}` : undefined} />
            <Tuile titre={x.enCirculation} valeur={nombre(stats.pointsEnCirculation)} />
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium text-stone-700">{x.visitesParJour}</h3>
            <div className="flex h-24 items-end gap-px rounded-xl bg-white p-2" dir="ltr">
              {stats.parJour.map((j) => (
                <div key={j.jour} title={`${j.jour} : ${j.visites}`} className="flex h-full flex-1 items-end">
                  <div className="w-full rounded-t bg-teal-600" style={{ height: `${(j.visites / max) * 100}%`, minHeight: j.visites ? 2 : 0 }} />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-stone-500" dir="ltr">
              <span>{stats.parJour[0]?.jour.slice(5)}</span>
              <span>{stats.parJour.at(-1)?.jour.slice(5)}</span>
            </div>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium text-stone-700">{x.employes}</h3>
            <ul className="divide-y divide-stone-200 rounded-xl bg-white text-sm">
              {stats.employes.map((e) => (
                <li key={e.id} className="flex justify-between px-3 py-2">
                  <span>{e.nom}</span>
                  <span className="text-stone-600">{t(x.gains, { n: nombre(e.gains) })} · {nombre(e.points)} pts</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="mb-1 text-sm font-medium text-stone-700">{x.recompensesPopulaires}</h3>
            {stats.recompenses.length === 0 ? <p className="text-sm text-stone-500">{x.aucuneRecompense}</p> : (
              <ul className="divide-y divide-stone-200 rounded-xl bg-white text-sm">
                {stats.recompenses.map((r) => (
                  <li key={r.nom} className="flex justify-between px-3 py-2">
                    <span>{lang === "ar" && r.nomAr ? r.nomAr : r.nom}</span>
                    <span className="text-stone-600">{nombre(r.servies)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Tuile({ titre, valeur, aide }: { titre: string; valeur: string; aide?: string }) {
  return (
    <div className="rounded-xl bg-white p-3">
      <p className="text-xs text-stone-500">{titre}</p>
      <p className="text-2xl font-semibold tabular-nums">{valeur}</p>
      {aide && <p className="text-xs text-stone-500">{aide}</p>}
    </div>
  );
}
