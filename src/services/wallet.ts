/**
 * Semaine 7 : carte Google Wallet.
 * - le client demande le lien depuis « Mes cartes » ; la carte porte le code fixe
 *   (gain de points seulement), le solde, et les offres s'il les a acceptées ;
 * - une synchronisation (toutes les 5 minutes, `npm run wallet:synchro`) envoie à
 *   Google ce qui a changé, et une notification pour chaque nouvelle offre.
 *
 * La position du client n'est jamais reçue : c'est le téléphone qui compare sa
 * position à celle des boutiques (`merchantLocations`).
 */
import { createHash } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import {
  type CarteWallet, type ClientWallet, type CommerceWallet, type ConfigWallet,
  classeFidelite, idObjet, lienAjout, objetFidelite,
} from "@/lib/google-wallet";
import { carreauxColores } from "@/lib/zellige";
import { apparenceDuCommerce, cheminLogo } from "./apparence";
import { offresVisibles } from "./offres";
import { ErreurPoints, qrFixeDeLaCarte } from "./points";

/** Une nouvelle offre déclenche une notification si elle a commencé il y a moins de 48 h. */
export const FENETRE_NOTIFICATION_H = 48;

export async function commerceWallet(db: Db, commercantId: string): Promise<CommerceWallet> {
  const c = await db.query.commercants.findFirst({ where: eq(s.commercants.id, commercantId) });
  if (!c) throw new ErreurPoints("commerce_inactif");
  const boutiques = await db.select({ latitude: s.boutiques.latitude, longitude: s.boutiques.longitude }).from(s.boutiques)
    .where(and(eq(s.boutiques.commercantId, commercantId), eq(s.boutiques.active, true), isNotNull(s.boutiques.latitude), isNotNull(s.boutiques.longitude)))
    .orderBy(s.boutiques.creeLe);
  return {
    id: c.id, nom: c.nom, couleur: apparenceDuCommerce(c).couleur, cheminLogo: c.logoVersion && cheminLogo(c.id, c.logoVersion),
    positions: boutiques.map((b) => ({ latitude: b.latitude!, longitude: b.longitude! })),
  };
}

async function carteWallet(db: Db, carteId: string, maintenant: Date): Promise<CarteWallet | null> {
  const [l] = await db.select({ carte: s.cartes, client: s.clients, commerce: s.commercants }).from(s.cartes)
    .innerJoin(s.commercants, eq(s.commercants.id, s.cartes.commercantId))
    .innerJoin(s.clients, eq(s.clients.id, s.cartes.clientId)).where(eq(s.cartes.id, carteId));
  if (!l?.carte.qrFixe) return null;
  const offres = await offresVisibles(db, l.carte, maintenant);
  const catalogue = await db.select({ prixPoints: s.recompenses.prixPoints }).from(s.recompenses)
    .where(and(eq(s.recompenses.commercantId, l.commerce.id), eq(s.recompenses.actif, true))).orderBy(asc(s.recompenses.prixPoints));
  const prochaine = catalogue.find((r) => r.prixPoints > l.carte.solde) ?? null;
  return {
    id: l.carte.id, commercantId: l.carte.commercantId, solde: l.carte.solde, qrFixe: l.carte.qrFixe,
    prenom: l.client.prenom, telephone: l.client.telephone,
    zellige: { couleur: apparenceDuCommerce(l.commerce).couleur, colores: carreauxColores(l.carte.solde, prochaine, catalogue.length) },
    offres: offres.map((o) => ({ id: o.id, titre: o.titre, details: o.details })),
  };
}

/** Lien « Ajouter à Google Wallet » pour une carte du client connecté. */
export async function lienGoogleWallet(db: Db, config: ConfigWallet, p: { clientId: string; carteId: string }, ctx: { maintenant: Date }) {
  await qrFixeDeLaCarte(db, p); // vérifie que la carte est à lui et crée le code fixe au besoin
  const carte = await carteWallet(db, p.carteId, ctx.maintenant);
  if (!carte) throw new ErreurPoints("mouvement_introuvable");
  const url = lienAjout(config, await commerceWallet(db, carte.commercantId), carte, ctx.maintenant);
  const [maj] = await db.update(s.cartes).set({ walletDemandeeLe: ctx.maintenant })
    .where(and(eq(s.cartes.id, carte.id), isNull(s.cartes.walletDemandeeLe))).returning({ id: s.cartes.id });
  if (maj) await db.insert(s.journal).values({ acteur: `client:${p.clientId}`, action: "wallet.demandee", cible: `carte:${carte.id}`, creeLe: ctx.maintenant });
  return url;
}

const empreinte = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

async function dejaEnvoye(db: Db, ressource: string, e: string) {
  const r = await db.query.walletSynchro.findFirst({ where: eq(s.walletSynchro.ressource, ressource) });
  return r?.empreinte === e;
}
const retenir = (db: Db, ressource: string, e: string, maintenant: Date) =>
  db.insert(s.walletSynchro).values({ ressource, empreinte: e, synchroLe: maintenant })
    .onConflictDoUpdate({ target: s.walletSynchro.ressource, set: { empreinte: e, synchroLe: maintenant } });

/**
 * Envoie à Google les classes et cartes qui ont changé, puis les notifications
 * des nouvelles offres. Une carte jamais enregistrée par le client (404) est
 * ignorée jusqu'à ce qu'il l'ajoute.
 */
export async function synchroniserWallet(db: Db, config: ConfigWallet, google: ClientWallet, ctx: { maintenant: Date }) {
  const bilan = { classes: 0, cartes: 0, notifications: 0, absentes: 0 };
  const cartes = await db.select({ id: s.cartes.id, commercantId: s.cartes.commercantId, accordOffres: s.cartes.accordOffres })
    .from(s.cartes).where(isNotNull(s.cartes.walletDemandeeLe));
  if (!cartes.length) return bilan;

  for (const commercantId of new Set(cartes.map((c) => c.commercantId))) {
    const classe = classeFidelite(config, await commerceWallet(db, commercantId));
    const id = classe.id;
    // L'id ne change pas, et le statut de revue est géré par Google après la création.
    const modifiable: Partial<typeof classe> = { ...classe };
    delete modifiable.id; delete modifiable.reviewStatus;
    const e = empreinte(modifiable);
    if (await dejaEnvoye(db, id, e)) continue;
    if (await google.modifier("loyaltyClass", id, modifiable)) {
      await retenir(db, id, e, ctx.maintenant);
      bilan.classes++;
    }
  }

  // Notifications avant la mise à jour des cartes : le message porte le même id
  // (« offre-<id> ») que celui de la carte, que Google refuserait en double.
  // Nouvelles offres, cartes qui les acceptent, une seule fois chacune.
  const recentes = await db.select().from(s.offres).where(and(
    isNull(s.offres.retireeLe), sql`${s.offres.debutLe} <= ${ctx.maintenant.toISOString()}::timestamptz`,
    sql`${s.offres.finLe} > ${ctx.maintenant.toISOString()}::timestamptz`,
    gte(s.offres.debutLe, new Date(ctx.maintenant.getTime() - FENETRE_NOTIFICATION_H * 3_600_000)),
    inArray(s.offres.commercantId, [...new Set(cartes.map((c) => c.commercantId))]),
  ));
  for (const o of recentes) {
    const cibles = cartes.filter((c) => c.commercantId === o.commercantId && c.accordOffres);
    if (!cibles.length) continue;
    const envoyees = new Set((await db.select({ carteId: s.walletNotifications.carteId }).from(s.walletNotifications)
      .where(and(eq(s.walletNotifications.offreId, o.id), inArray(s.walletNotifications.carteId, cibles.map((c) => c.id))))).map((x) => x.carteId));
    for (const c of cibles.filter((x) => !envoyees.has(x.id))) {
      const ok = await google.notifier(idObjet(config, c.id), { id: `offre-${o.id}`, header: o.titre, body: o.details ?? o.titre });
      if (!ok) continue;
      await db.insert(s.walletNotifications).values({ carteId: c.id, offreId: o.id, envoyeeLe: ctx.maintenant }).onConflictDoNothing();
      bilan.notifications++;
    }
  }

  for (const c of cartes) {
    const donnees = await carteWallet(db, c.id, ctx.maintenant);
    if (!donnees) continue;
    const objet = objetFidelite(config, donnees);
    const id = objet.id;
    const modifiable: Partial<typeof objet> = { ...objet };
    delete modifiable.id; delete modifiable.classId;
    const e = empreinte(modifiable);
    if (await dejaEnvoye(db, id, e)) continue;
    if (await google.modifier("loyaltyObject", id, modifiable)) {
      await retenir(db, id, e, ctx.maintenant);
      bilan.cartes++;
    } else {
      bilan.absentes++;
    }
  }
  return bilan;
}
