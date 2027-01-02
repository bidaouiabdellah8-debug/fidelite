"use client";
import Link from "next/link";
import { useState } from "react";
import { messageErreur, t } from "@/lib/texte";
import type { Dictionnaire } from "../../dictionnaires";

type Props = { slug: string; lang: "fr" | "ar"; d: Pick<Dictionnaire, "inscription" | "erreurs"> };

async function appeler(url: string, corps: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  return { ok: r.ok, json: await r.json().catch(() => null) };
}

const champ = "w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-lg outline-none focus:border-teal-600";
const bouton = "w-full rounded-xl bg-teal-700 px-4 py-3 text-lg font-semibold text-white disabled:opacity-50";

export function Inscription({ slug, lang, d }: Props) {
  const i = d.inscription;
  const [etape, setEtape] = useState<"numero" | "code" | "fini">("numero");
  const [telephone, setTelephone] = useState("");
  const [prenom, setPrenom] = useState("");
  const [canal, setCanal] = useState<"sms" | "whatsapp">("whatsapp");
  const [accord, setAccord] = useState(false);
  const [code, setCode] = useState("");
  const [codeEssai, setCodeEssai] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);
  const [resultat, setResultat] = useState<{ nouveauClient: boolean; bonus: number } | null>(null);

  async function envoyer<T>(fn: () => Promise<{ ok: boolean; json: T }>, suite: (j: T) => void) {
    setErreur(null);
    setAttente(true);
    try {
      const r = await fn();
      if (r.ok) suite(r.json);
      else setErreur(messageErreur(d.erreurs, r.json as never));
    } catch {
      setErreur(d.erreurs.reseau);
    } finally {
      setAttente(false);
    }
  }

  if (etape === "fini" && resultat) {
    return (
      <div className="rounded-2xl bg-white p-5 text-center ring-1 ring-stone-200">
        <p className="text-lg font-semibold">{resultat.nouveauClient ? i.bienvenue : i.dejaInscrit}</p>
        {resultat.bonus > 0 && <p className="mt-1 text-2xl font-bold text-teal-700">{t(i.bonus, { n: resultat.bonus })}</p>}
        <Link href={`/${lang}/moi`} className={`${bouton} mt-4 block`}>{i.voirCarte}</Link>
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-2xl bg-white p-5 ring-1 ring-stone-200"
      onSubmit={(e) => {
        e.preventDefault();
        if (etape === "numero") {
          envoyer(() => appeler("/api/auth/code", { telephone, canal, langue: lang }), (j: { codeEssai?: string } | null) => {
            setCodeEssai(j?.codeEssai ?? null);
            setEtape("code");
          });
        } else {
          envoyer(
            () => appeler("/api/auth/verifier", { telephone, code, prenom: prenom || undefined, accordMarketing: accord, langue: lang, commerceSlug: slug }),
            (j: { nouveauClient: boolean; carte: { bonus: number } | null }) => {
              setResultat({ nouveauClient: j.nouveauClient, bonus: j.carte?.bonus ?? 0 });
              setEtape("fini");
            },
          );
        }
      }}
    >
      <h2 className="text-lg font-semibold">{i.titre}</h2>
      {etape === "numero" ? (
        <>
          <label className="block">
            <span className="mb-1 block text-sm">{i.telephone}</span>
            <input className={champ} dir="ltr" type="tel" inputMode="tel" autoComplete="tel" required
              placeholder={i.telephoneAide} value={telephone} onChange={(e) => setTelephone(e.target.value)} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm">{i.prenom}</span>
            <input className={champ} autoComplete="given-name" maxLength={80} value={prenom} onChange={(e) => setPrenom(e.target.value)} />
          </label>
          <fieldset className="flex items-center gap-3 text-sm">
            <legend className="mb-1">{i.canal}</legend>
            {(["whatsapp", "sms"] as const).map((c) => (
              <label key={c} className="flex items-center gap-1">
                <input type="radio" name="canal" checked={canal === c} onChange={() => setCanal(c)} /> {i[c]}
              </label>
            ))}
          </fieldset>
          {/* Loi 09-08 : case non cochée par défaut, consentement explicite. */}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={accord} onChange={(e) => setAccord(e.target.checked)} />
            <span>{i.accord}</span>
          </label>
          <button className={bouton} disabled={attente}>{i.recevoirCode}</button>
          <p className="text-xs text-stone-500">
            {i.mentions} <a href={`/${lang}/conditions`} className="underline" target="_blank" rel="noreferrer">{i.conditions}</a>
          </p>
        </>
      ) : (
        <>
          {codeEssai && <p className="rounded-lg bg-amber-100 p-3 text-center text-amber-900">{t(i.codeEssai, { code: codeEssai })}</p>}
          <label className="block">
            <span className="mb-1 block text-sm">{i.code}</span>
            <input className={`${champ} text-center tracking-[0.5em]`} dir="ltr" inputMode="numeric" autoComplete="one-time-code"
              pattern="\d{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button className={bouton} disabled={attente || code.length !== 6}>{i.valider}</button>
          <button type="button" className="w-full text-sm text-stone-600 underline" onClick={() => { setEtape("numero"); setCode(""); setErreur(null); }}>
            {i.renvoyer}
          </button>
        </>
      )}
      {erreur && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erreur}</p>}
    </form>
  );
}
