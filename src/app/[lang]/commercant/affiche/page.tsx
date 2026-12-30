/**
 * Affiche du comptoir (semaine 9) : le QR qui ouvre la page d'inscription du
 * commerce, en français et en arabe, prête à imprimer (A5 ou A4).
 * Réservée au patron connecté.
 */
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { Suspense } from "react";
import { db, schema as s } from "@/db";
import { peut } from "@/lib/droits";
import { sessionEmploye } from "@/lib/http";
import { BoutonImprimer } from "./imprimer";

/** Adresse publique : APP_URL en production, sinon l'hôte de la requête. */
async function origine() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const hote = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (hote.startsWith("localhost") ? "http" : "https");
  return `${proto}://${hote}`;
}

async function Affiche() {
  const session = await sessionEmploye();
  if (!session || !peut(session.employe.role, "gererRecompenses")) {
    return <p className="p-5">Réservé au patron : connectez-vous dans l&apos;espace commerçant.</p>;
  }
  const commerce = await db().query.commercants.findFirst({ where: eq(s.commercants.id, session.employe.commercantId) });
  if (!commerce) return null;
  const lien = `${await origine()}/c/${commerce.slug}`;
  const svg = await QRCode.toString(lien, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return (
    <div className="mx-auto flex min-h-[90vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center print:min-h-0">
      <p className="text-3xl font-bold">{commerce.nom}</p>
      <p className="text-xl">Gagnez des points à chaque achat</p>
      <p className="text-xl" dir="rtl" lang="ar">اربح نقاط مع كل شراء</p>
      {/* SVG produit par la bibliothèque qrcode à partir de notre propre lien. */}
      <div className="w-72 max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-lg font-semibold">Scannez avec l&apos;appareil photo</p>
      <p className="text-lg font-semibold" dir="rtl" lang="ar">سكاني بالكاميرا ديال التيليفون</p>
      <p className="text-sm text-stone-500" dir="ltr">{lien.replace(/^https?:\/\//, "")}</p>
      <p className="text-sm text-stone-500">Inscription gratuite en 30 secondes avec votre numéro · التسجيل مجاني</p>
      <BoutonImprimer />
    </div>
  );
}

export default function Page() {
  return (
    <main className="flex-1 bg-white">
      <Suspense fallback={<p className="p-5 text-stone-500">…</p>}>
        <Affiche />
      </Suspense>
    </main>
  );
}
