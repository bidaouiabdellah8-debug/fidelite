/**
 * Offres d'un commerce, affichées dans « Mes cartes » des clients qui ont
 * accepté les offres de ce commerce. Aucune position n'est reçue ni stockée.
 */
import { and, asc, count, desc, eq, gt, isNull, lte } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import type { Employe } from "./points";

export const LIMITES_OFFRES = { activesMax: 5, dureeMaxJours: 60 };

export class ErreurOffre extends Error {
  constructor(public code: "interdit" | "offre_invalide" | "trop_d_offres" | "offre_introuvable" | "carte_introuvable", public details: Record<string, unknown> = {}) {
    super(code);
  }
}

const actives = (maintenant: Date) => and(
  isNull(s.offres.retireeLe), lte(s.offres.debutLe, maintenant), gt(s.offres.finLe, maintenant),
);

export async function creerOffre(
  db: Db,
  p: { employe: Employe; titre: string; titreAr?: string; details?: string; detailsAr?: string; debutLe?: Date; finLe: Date },
  ctx: { maintenant: Date },
) {
  if (!peut(p.employe.role, "gererOffres")) throw new ErreurOffre("interdit");
  const titre = p.titre.trim();
  const debutLe = p.debutLe ?? ctx.maintenant;
  if (titre.length < 3 || titre.length > 60) throw new ErreurOffre("offre_invalide", { champ: "titre" });
  if (!(p.finLe > debutLe) || p.finLe <= ctx.maintenant) throw new ErreurOffre("offre_invalide", { champ: "fin" });
  if (p.finLe.getTime() - debutLe.getTime() > LIMITES_OFFRES.dureeMaxJours * 86_400_000) {
    throw new ErreurOffre("offre_invalide", { champ: "fin", dureeMaxJours: LIMITES_OFFRES.dureeMaxJours });
  }
  const [{ n }] = await db.select({ n: count() }).from(s.offres)
    .where(and(eq(s.offres.commercantId, p.employe.commercantId), isNull(s.offres.retireeLe), gt(s.offres.finLe, ctx.maintenant)));
  if (n >= LIMITES_OFFRES.activesMax) throw new ErreurOffre("trop_d_offres", { max: LIMITES_OFFRES.activesMax });

  const nettoyer = (v?: string, max = 280) => v?.trim().slice(0, max) || null;
  const [offre] = await db.insert(s.offres).values({
    commercantId: p.employe.commercantId, titre, titreAr: nettoyer(p.titreAr, 60),
    details: nettoyer(p.details), detailsAr: nettoyer(p.detailsAr),
    debutLe, finLe: p.finLe, creeParEmployeId: p.employe.id, creeLe: ctx.maintenant,
  }).returning();
  await db.insert(s.journal).values({ acteur: `employe:${p.employe.id}`, action: "offre.creee", cible: `offre:${offre.id}` });
  return offre;
}

export async function retirerOffre(db: Db, p: { employe: Employe; offreId: string }, ctx: { maintenant: Date }) {
  if (!peut(p.employe.role, "gererOffres")) throw new ErreurOffre("interdit");
  const r = await db.update(s.offres).set({ retireeLe: ctx.maintenant })
    .where(and(eq(s.offres.id, p.offreId), eq(s.offres.commercantId, p.employe.commercantId), isNull(s.offres.retireeLe)))
    .returning({ id: s.offres.id });
  if (!r.length) throw new ErreurOffre("offre_introuvable");
  await db.insert(s.journal).values({ acteur: `employe:${p.employe.id}`, action: "offre.retiree", cible: `offre:${p.offreId}` });
}

/** Pour le patron : offres en cours ou à venir, et nombre de clients qui les verront. */
export async function offresDuCommerce(db: Db, employe: Employe, maintenant: Date) {
  if (!peut(employe.role, "gererOffres")) throw new ErreurOffre("interdit");
  const liste = await db.select().from(s.offres)
    .where(and(eq(s.offres.commercantId, employe.commercantId), isNull(s.offres.retireeLe), gt(s.offres.finLe, maintenant)))
    .orderBy(desc(s.offres.creeLe));
  const [{ abonnes }] = await db.select({ abonnes: count() }).from(s.cartes)
    .innerJoin(s.clients, eq(s.cartes.clientId, s.clients.id))
    .where(and(eq(s.cartes.commercantId, employe.commercantId), eq(s.cartes.accordOffres, true),
      eq(s.clients.bloque, false), isNull(s.clients.supprimeLe)));
  return { offres: liste, clientsQuiAcceptent: abonnes };
}

/** Pour le client : offres en cours d'un commerce, seulement si sa carte a l'accord. */
export async function offresVisibles(db: Db, carte: { commercantId: string; accordOffres: boolean }, maintenant: Date) {
  if (!carte.accordOffres) return [];
  return db.select({
    id: s.offres.id, titre: s.offres.titre, titreAr: s.offres.titreAr, details: s.offres.details,
    detailsAr: s.offres.detailsAr, finLe: s.offres.finLe,
  }).from(s.offres)
    .where(and(eq(s.offres.commercantId, carte.commercantId), actives(maintenant)))
    .orderBy(asc(s.offres.finLe));
}

/** Le client accepte ou refuse les offres d'un commerce, depuis sa carte. Gratuit et immédiat. */
export async function changerAccordOffres(
  db: Db, p: { clientId: string; carteId: string; accord: boolean; ip?: string }, ctx: { maintenant: Date },
) {
  const r = await db.update(s.cartes).set({ accordOffres: p.accord, accordOffresLe: ctx.maintenant })
    .where(and(eq(s.cartes.id, p.carteId), eq(s.cartes.clientId, p.clientId)))
    .returning({ id: s.cartes.id });
  if (!r.length) throw new ErreurOffre("carte_introuvable");
  await db.insert(s.journal).values({
    acteur: `client:${p.clientId}`, action: p.accord ? "offres.accepte" : "offres.refuse", cible: `carte:${p.carteId}`, adresseIp: p.ip,
  });
}
