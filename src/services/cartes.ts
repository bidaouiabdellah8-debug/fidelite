import { and, asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { carreauxColores } from "@/lib/zellige";
import { apparenceDuCommerce } from "./apparence";
import { offresVisibles } from "./offres";
import { qrFixeDeLaCarte } from "./points";

/** Les cartes d'un client, avec la prochaine récompense (« encore 24 points pour un café offert »). */
export async function cartesDuClient(db: Db, clientId: string, maintenant: Date = new Date()) {
  const cartes = await db.select({ carte: s.cartes, commerce: s.commercants }).from(s.cartes)
    .innerJoin(s.commercants, eq(s.cartes.commercantId, s.commercants.id))
    .where(eq(s.cartes.clientId, clientId))
    .orderBy(asc(s.commercants.nom));
  return Promise.all(cartes.map(async ({ carte, commerce }) => {
    const catalogue = await db.select().from(s.recompenses)
      .where(and(eq(s.recompenses.commercantId, commerce.id), eq(s.recompenses.actif, true)))
      .orderBy(asc(s.recompenses.prixPoints));
    const prochaine = catalogue.find((r) => r.prixPoints > carte.solde) ?? null;
    const disponibles = catalogue.filter((r) => r.prixPoints <= carte.solde);
    const offres = await offresVisibles(db, carte, maintenant);
    return {
      carteId: carte.id, solde: carte.solde, accordOffres: carte.accordOffres, offres,
      commerce: { nom: commerce.nom, slug: commerce.slug, ville: commerce.ville, ...apparenceDuCommerce(commerce) },
      carreaux: carreauxColores(carte.solde, prochaine, disponibles.length),
      disponibles: disponibles.map((r) => ({ id: r.id, nom: r.nom, nomAr: r.nomAr, prixPoints: r.prixPoints })),
      prochaine: prochaine && { nom: prochaine.nom, nomAr: prochaine.nomAr, prixPoints: prochaine.prixPoints, manque: prochaine.prixPoints - carte.solde },
    };
  }));
}

/** Nom du commerce et code fixe d'une carte du client, pour Apple Wallet. `null` si la carte n'est pas à lui. */
export async function carteAppleWallet(db: Db, p: { clientId: string; carteId: string }) {
  if (!/^[0-9a-f-]{36}$/.test(p.carteId)) return null;
  const [l] = await db.select({ commerce: s.commercants.nom }).from(s.cartes)
    .innerJoin(s.commercants, eq(s.cartes.commercantId, s.commercants.id))
    .where(and(eq(s.cartes.id, p.carteId), eq(s.cartes.clientId, p.clientId)));
  return l ? { commerce: l.commerce, qrFixe: await qrFixeDeLaCarte(db, p) } : null;
}
