/**
 * Page publique d'un commerce : c'est elle qu'ouvre le QR affiché au comptoir.
 * Semaine 1 : affiche le commerce, sa règle et son catalogue depuis la base.
 * Semaine 2 : formulaire d'inscription (téléphone + code SMS/WhatsApp + accord 09-08).
 */
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { COULEURS } from "@/lib/zellige";
import { apparenceDuCommerce } from "@/services/apparence";
import { LogoCommerce } from "../../carte-zellige";
import { dictionnaire, langueCourante, t, type Dictionnaire, type Langue } from "../../dictionnaires";
import { Inscription } from "./inscription";

async function Commerce({ params, d, lang }: { params: Promise<{ slug: string }>; d: Dictionnaire; lang: Langue }) {
  const { slug } = await params;
  const commerce = await db().query.commercants.findFirst({ where: eq(s.commercants.slug, slug) });
  if (!commerce || commerce.statut === "suspendu") notFound();
  const [regles, catalogue] = await Promise.all([
    db().query.reglesPoints.findFirst({ where: eq(s.reglesPoints.commercantId, commerce.id) }),
    db().select().from(s.recompenses)
      .where(and(eq(s.recompenses.commercantId, commerce.id), eq(s.recompenses.actif, true)))
      .orderBy(asc(s.recompenses.prixPoints)),
  ]);
  const apparence = apparenceDuCommerce(commerce);
  return (
    <>
      <p className="text-sm text-stone-500">{[commerce.quartier, commerce.ville].filter(Boolean).join(", ")}</p>
      <h1 className="mb-4 text-2xl font-bold">{commerce.nom}</h1>
      {regles && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl p-4 text-white" style={{ backgroundColor: COULEURS[apparence.couleur].fond }}>
          <LogoCommerce nom={commerce.nom} {...apparence} />
          <div>
            <p className="font-semibold">{t(d.commerce.inscription, { bonus: regles.bonusBienvenue })}</p>
            <p className="text-sm opacity-90">
              {regles.mode === "visite"
                ? t(d.commerce.regleVisite, { points: regles.pointsParVisite })
                : t(d.commerce.regle, { taux: Number(regles.pointsParDirham) })}
            </p>
          </div>
        </div>
      )}
      <h2 className="mb-2 font-semibold">{d.commerce.catalogue}</h2>
      <ul className="divide-y divide-stone-200 rounded-2xl bg-white ring-1 ring-stone-200">
        {catalogue.map((r) => (
          <li key={r.id} className="flex items-center justify-between p-4">
            <span>{lang === "ar" && r.nomAr ? r.nomAr : r.nom}</span>
            <span className="font-semibold text-teal-700">{t(d.commerce.points, { n: r.prixPoints })}</span>
          </li>
        ))}
      </ul>
      <div className="mt-6">
        <Inscription slug={commerce.slug} lang={lang} d={{ inscription: d.inscription, erreurs: d.erreurs }} />
      </div>
    </>
  );
}

export default async function Page({ params }: PageProps<"/[lang]/c/[slug]">) {
  const [d, lang] = await Promise.all([dictionnaire(), langueCourante()]);
  return (
    <main className="mx-auto w-full max-w-md flex-1 p-5">
      <Suspense fallback={<p className="text-stone-500">{d.commerce.chargement}</p>}>
        <Commerce params={params} d={d} lang={lang} />
      </Suspense>
    </main>
  );
}
