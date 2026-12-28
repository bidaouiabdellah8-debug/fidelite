/**
 * Adresse et position GPS de la boutique. Elles serviront à la carte Google
 * Wallet : c'est le téléphone du client qui compare sa position à celle-ci,
 * la plateforme ne reçoit jamais la position des clients. 10 adresses au plus
 * par carte chez Google comme chez Apple.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import type { Employe } from "./points";

export class ErreurBoutique extends Error {
  constructor(public code: "interdit" | "position_invalide" | "boutique_introuvable") {
    super(code);
  }
}

/** Cadre large autour du Maroc (Tanger → Lagouira, Atlantique → Figuig). */
export function positionAuMaroc(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= 20.7 && lat <= 36.0 && lon >= -17.2 && lon <= -0.9;
}

export async function boutiqueDeLEmploye(db: Db, employe: Employe) {
  const b = await db.query.boutiques.findFirst({ where: eq(s.boutiques.id, employe.boutiqueId) });
  if (!b) throw new ErreurBoutique("boutique_introuvable");
  return { id: b.id, nom: b.nom, adresse: b.adresse, latitude: b.latitude, longitude: b.longitude };
}

export async function modifierBoutique(
  db: Db, p: { employe: Employe; adresse?: string; latitude: number; longitude: number },
) {
  if (!peut(p.employe.role, "reglerPoints")) throw new ErreurBoutique("interdit");
  if (!positionAuMaroc(p.latitude, p.longitude)) throw new ErreurBoutique("position_invalide");
  // 5 décimales ≈ 1 m : assez précis, inutile d'en garder plus.
  const arrondi = (v: number) => Math.round(v * 1e5) / 1e5;
  const r = await db.update(s.boutiques).set({
    latitude: arrondi(p.latitude), longitude: arrondi(p.longitude),
    ...(p.adresse !== undefined ? { adresse: p.adresse.trim().slice(0, 200) || null } : {}),
  }).where(and(eq(s.boutiques.id, p.employe.boutiqueId), eq(s.boutiques.commercantId, p.employe.commercantId)))
    .returning();
  if (!r.length) throw new ErreurBoutique("boutique_introuvable");
  await db.insert(s.journal).values({ acteur: `employe:${p.employe.id}`, action: "boutique.position", cible: `boutique:${r[0].id}` });
  return r[0];
}
