"use client";
/**
 * Écran de caisse (ouvert toute la journée) : scanner le QR du client ou taper
 * son numéro, taper le montant, valider. Objectif du doc : moins de 10 secondes.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../dictionnaires";

type D = Pick<Dictionnaire, "caisse" | "erreurs">;
type Resultat = {
  mouvementId: number; points: number; solde: number; rejoue: boolean;
  client: { prenom: string | null; telephoneFin: string };
  disponibles: string[]; prochaine: { nom: string; manque: number } | null;
};
type Service = { recompense: { nom: string; nomAr: string | null }; points: number; solde: number; client: { prenom: string | null; telephoneFin: string } };
type Ligne = {
  id: number; type: "gain" | "annulation" | "echange"; points: number; montantDh: string | null; creeLe: string;
  employe: string | null; prenom: string | null; telephoneFin: string; annule: boolean;
};

const champ = "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-2xl outline-none focus:border-teal-600";
const nouvelleCle = () => crypto.randomUUID();

async function poster(url: string, corps: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  return { ok: r.ok, json: await r.json().catch(() => null) };
}

function Scanner({ onLu, texte }: { onLu: (qr: string) => void; texte: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [refuse, setRefuse] = useState(false);
  useEffect(() => {
    let scanner: { start(): Promise<void>; destroy(): void } | undefined;
    let fini = false;
    import("qr-scanner").then(({ default: QrScanner }) => {
      if (fini || !video.current) return;
      const s = new QrScanner(video.current, (r) => onLu(r.data), {
        preferredCamera: "environment", highlightScanRegion: true, maxScansPerSecond: 8, returnDetailedScanResult: true,
      });
      scanner = s;
      s.start().catch(() => setRefuse(true));
    });
    return () => { fini = true; scanner?.destroy(); };
  }, [onLu]);
  return (
    <div className="overflow-hidden rounded-2xl bg-black">
      <video ref={video} className="aspect-square w-full object-cover" muted playsInline />
      {refuse && <p className="bg-amber-50 p-3 text-sm text-amber-800">{texte}</p>}
    </div>
  );
}

export function Caisse({ d, patron, lang }: { d: D; patron: boolean; lang: "fr" | "ar" }) {
  const c = d.caisse;
  const [mode, setMode] = useState<"scanner" | "numero">("scanner");
  const [qr, setQr] = useState<string | null>(null);
  const [telephone, setTelephone] = useState("");
  const [montant, setMontant] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [journee, setJournee] = useState<Ligne[]>([]);
  const [aConfirmer, setAConfirmer] = useState<Ligne | null>(null);
  // Même clé tant que la même opération est retentée : jamais comptée deux fois.
  const cle = useRef(nouvelleCle());
  const refMontant = useRef<HTMLInputElement>(null);

  const chargerJournee = useCallback(async () => {
    const r = await fetch("/api/mouvements/jour", { cache: "no-store" }).catch(() => null);
    if (r?.ok) setJournee(((await r.json()) as { mouvements: Ligne[] }).mouvements);
  }, []);
  useEffect(() => {
    // Chargement initial de la liste du jour (appel réseau, pas un état dérivé).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void chargerJournee();
  }, [chargerJournee]);

  const qrLu = useCallback(async (contenu: string) => {
    setErreur(null);
    if (contenu.startsWith("E1.")) {
      // QR de récompense : on valide tout de suite, pas de montant à taper.
      setQr("…");
      const r = await poster("/api/echanges/valider", { qr: contenu }).catch(() => null);
      setQr(null);
      if (!r) return setErreur(d.erreurs.reseau);
      if (r.ok) { setService(r.json as Service); void chargerJournee(); }
      else setErreur(messageErreur(d.erreurs, r.json));
      return;
    }
    setQr(contenu);
    setTimeout(() => refMontant.current?.focus(), 50);
  }, [d.erreurs, chargerJournee]);

  function recommencer() {
    setQr(null); setTelephone(""); setMontant(""); setResultat(null); setService(null); setErreur(null);
    cle.current = nouvelleCle();
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null); setAttente(true);
    try {
      const montantDh = Number(montant.replace(",", "."));
      const r = await poster("/api/mouvements/gain", {
        ...(mode === "scanner" ? { qr } : { telephone }), montantDh, cleUnique: cle.current,
      });
      if (r.ok) { setResultat(r.json as Resultat); void chargerJournee(); }
      else {
        setErreur(messageErreur(d.erreurs, r.json));
        // Opération refusée : la prochaine tentative est une nouvelle opération.
        cle.current = nouvelleCle();
        if (r.json?.erreur === "qr_expire" || r.json?.erreur === "qr_invalide") setQr(null);
      }
    } catch {
      setErreur(d.erreurs.reseau); // même clé gardée : renvoyer ne comptera pas deux fois
    } finally {
      setAttente(false);
    }
  }

  async function annuler(l: Ligne) {
    setAConfirmer(null);
    const r = await poster(`/api/mouvements/${l.id}/annuler`, { cleUnique: nouvelleCle() }).catch(() => null);
    if (!r) setErreur(d.erreurs.reseau);
    else if (!r.ok) setErreur(messageErreur(d.erreurs, r.json));
    void chargerJournee();
  }

  if (service) {
    return (
      <div className="space-y-3 text-center">
        <div className="rounded-2xl bg-amber-400 p-6 text-stone-900">
          <p className="text-4xl font-bold">{t(c.servir, { nom: lang === "ar" && service.recompense.nomAr ? service.recompense.nomAr : service.recompense.nom })}</p>
          <p className="mt-2 text-lg">{service.client.prenom ?? `••${service.client.telephoneFin}`}</p>
          <p>{t(c.pointsRetires, { n: service.points, solde: service.solde })}</p>
        </div>
        <button className="w-full rounded-xl bg-stone-900 px-4 py-4 text-lg font-semibold text-white" onClick={recommencer} autoFocus>
          {c.suivant}
        </button>
      </div>
    );
  }

  if (resultat) {
    return (
      <div className="space-y-3 text-center">
        <div className="rounded-2xl bg-teal-700 p-6 text-white">
          <p className="text-5xl font-bold">{t(c.plus, { n: resultat.points })}</p>
          <p className="mt-2 text-lg">{resultat.client.prenom ?? `••${resultat.client.telephoneFin}`}</p>
          <p>{t(c.solde, { n: resultat.solde })}</p>
          {resultat.disponibles.length > 0 && <p className="mt-2 font-semibold">{t(c.disponible, { nom: resultat.disponibles.join(", ") })}</p>}
          {resultat.prochaine && <p className="mt-1 text-sm opacity-90">{t(c.manque, { n: resultat.prochaine.manque, nom: resultat.prochaine.nom })}</p>}
          {resultat.rejoue && <p className="mt-2 text-sm">{c.dejaEnregistre}</p>}
        </div>
        <button className="w-full rounded-xl bg-stone-900 px-4 py-4 text-lg font-semibold text-white" onClick={recommencer} autoFocus>
          {c.suivant}
        </button>
      </div>
    );
  }

  const pret = (mode === "scanner" ? Boolean(qr) : telephone.length >= 9) && Number(montant.replace(",", ".")) > 0;
  return (
    <div className="space-y-4">
      <form onSubmit={valider} className="space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-stone-200 p-1 text-sm">
          {(["scanner", "numero"] as const).map((m) => (
            <button key={m} type="button" onClick={() => { setMode(m); setErreur(null); }}
              className={`rounded-lg px-3 py-2 ${mode === m ? "bg-white font-semibold shadow" : ""}`}>
              {c[m]}
            </button>
          ))}
        </div>
        {mode === "scanner" ? (
          qr ? <p className="rounded-xl bg-teal-50 p-3 text-center font-semibold text-teal-800">{c.qrLu}</p>
            : <><Scanner onLu={qrLu} texte={c.camera} /><p className="text-center text-xs text-stone-500">{c.consigneScan}</p></>
        ) : (
          <input className={champ} dir="ltr" type="tel" inputMode="tel" placeholder="06…" value={telephone}
            onChange={(e) => setTelephone(e.target.value)} />
        )}
        <label className="block">
          <span className="mb-1 block text-sm">{c.montant}</span>
          <input ref={refMontant} className={champ} dir="ltr" inputMode="decimal" value={montant}
            onChange={(e) => setMontant(e.target.value.replace(/[^\d.,]/g, ""))} />
        </label>
        <button className="w-full rounded-xl bg-teal-700 px-4 py-4 text-xl font-semibold text-white disabled:opacity-40" disabled={!pret || attente}>
          {c.valider}
        </button>
        {erreur && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
      </form>

      <section>
        <h2 className="mb-2 font-semibold">{c.jour}</h2>
        {journee.length === 0 && <p className="text-sm text-stone-500">{c.aucune}</p>}
        <ul className="divide-y divide-stone-200 rounded-2xl bg-white ring-1 ring-stone-200">
          {journee.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-2 p-3 text-sm">
              <div>
                <p className={l.annule ? "line-through text-stone-400" : ""}>
                  <span className="font-semibold">{l.points > 0 ? `+${l.points}` : l.points}</span>
                  {" · "}{l.prenom ?? `••${l.telephoneFin}`}{l.montantDh ? ` · ${Number(l.montantDh)} DH` : ""}
                </p>
                <p className="text-xs text-stone-500" dir="ltr">
                  {new Date(l.creeLe).toLocaleTimeString(lang === "ar" ? "ar-MA" : "fr-MA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" })}
                  {l.type === "annulation" ? ` · ${c.annulation}` : l.type === "echange" ? ` · ${c.recompense}` : ""}{l.employe ? ` · ${t(c.par, { nom: l.employe })}` : ""}
                </p>
              </div>
              {l.annule ? <span className="text-xs text-stone-400">{c.annule}</span>
                : patron && l.type === "gain" && (
                  aConfirmer?.id === l.id ? (
                    <span className="flex gap-1">
                      <button className="rounded-lg bg-red-600 px-2 py-1 text-white" onClick={() => annuler(l)}>{c.oui}</button>
                      <button className="rounded-lg border px-2 py-1" onClick={() => setAConfirmer(null)}>{c.non}</button>
                    </span>
                  ) : (
                    <button className="rounded-lg border border-red-300 px-2 py-1 text-red-700" onClick={() => setAConfirmer(l)}
                      title={t(c.confirmerAnnulation, { n: l.points })}>{c.annuler}</button>
                  )
                )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
