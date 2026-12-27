/**
 * Semaine 5 : récompenses.
 *
 * 1. Le client choisit « Café offert — 120 points » : un échange « en attente »
 *    est créé, valable 5 minutes, avec un QR à usage unique. Rien n'est retiré.
 * 2. Le serveur scanne ce QR : on vérifie et on retire les points en une seule
 *    transaction ; l'écran affiche « Servir : 1 café offert ».
 * 3. Sans scan dans les 5 minutes, l'échange expire et rien n'est retiré.
 *
 * Le code fixe de carte Wallet et le QR personnel ne permettent jamais d'échanger.
 */
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import { lireQrEchange, qrEchange } from "@/lib/qr";
import type { Employe } from "./points";

export const ECHANGE_VALIDITE_MIN = 5;

export class ErreurRecompense extends Error {
  constructor(
    public code:
      | "interdit" | "recompense_introuvable" | "carte_introuvable" | "solde_insuffisant" | "rupture"
      | "qr_invalide" | "pas_un_qr_echange" | "echange_introuvable" | "echange_expire" | "deja_servi"
      | "echange_annule" | "autre_commerce" | "recompense_invalide",
    public details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const contrainte = (e: unknown) => String((e as { cause?: { constraint?: string } }).cause?.constraint ?? "");

// ---------- Côté client ----------

export async function demanderEchange(
  db: Db, p: { clientId: string; recompenseId: string }, ctx: { maintenant: Date; secretQr: string },
) {
  const recompense = await db.query.recompenses.findFirst({ where: eq(s.recompenses.id, p.recompenseId) });
  if (!recompense || !recompense.actif) throw new ErreurRecompense("recompense_introuvable");
  if (recompense.stock !== null && recompense.stock <= 0) throw new ErreurRecompense("rupture");
  const carte = await db.query.cartes.findFirst({
    where: and(eq(s.cartes.clientId, p.clientId), eq(s.cartes.commercantId, recompense.commercantId)),
  });
  if (!carte) throw new ErreurRecompense("carte_introuvable");
  if (carte.solde < recompense.prixPoints) {
    throw new ErreurRecompense("solde_insuffisant", { manque: recompense.prixPoints - carte.solde });
  }

  const echange = await db.transaction(async (tx) => {
    // Un seul échange en attente par carte : une nouvelle demande remplace la précédente.
    await tx.update(s.echanges).set({ statut: "annule" })
      .where(and(eq(s.echanges.carteId, carte.id), eq(s.echanges.statut, "en_attente")));
    const [e] = await tx.insert(s.echanges).values({
      carteId: carte.id, recompenseId: recompense.id, prixPoints: recompense.prixPoints,
      expireLe: new Date(ctx.maintenant.getTime() + ECHANGE_VALIDITE_MIN * 60_000), creeLe: ctx.maintenant,
    }).returning();
    return e;
  });
  return {
    echangeId: echange.id, qr: qrEchange(ctx.secretQr, echange.id), expireLe: echange.expireLe,
    recompense: { nom: recompense.nom, nomAr: recompense.nomAr, prixPoints: recompense.prixPoints },
  };
}

export async function annulerEchangeClient(db: Db, p: { clientId: string; echangeId: string }) {
  const [ligne] = await db.select({ e: s.echanges }).from(s.echanges)
    .innerJoin(s.cartes, eq(s.echanges.carteId, s.cartes.id))
    .where(and(eq(s.echanges.id, p.echangeId), eq(s.cartes.clientId, p.clientId)));
  if (!ligne) throw new ErreurRecompense("echange_introuvable");
  await db.update(s.echanges).set({ statut: "annule" })
    .where(and(eq(s.echanges.id, p.echangeId), eq(s.echanges.statut, "en_attente")));
}

/** Pour l'écran du client : savoir si le serveur a validé. */
export async function etatEchange(db: Db, p: { clientId: string; echangeId: string }, maintenant: Date) {
  const [ligne] = await db.select({ e: s.echanges, carte: s.cartes }).from(s.echanges)
    .innerJoin(s.cartes, eq(s.echanges.carteId, s.cartes.id))
    .where(and(eq(s.echanges.id, p.echangeId), eq(s.cartes.clientId, p.clientId)));
  if (!ligne) throw new ErreurRecompense("echange_introuvable");
  const statut = ligne.e.statut === "en_attente" && ligne.e.expireLe <= maintenant ? "expire" : ligne.e.statut;
  return { statut, solde: ligne.carte.solde, expireLe: ligne.e.expireLe };
}

// ---------- Côté commerçant ----------

export async function validerEchange(
  db: Db, p: { employe: Employe; qr: string }, ctx: { maintenant: Date; secretQr: string },
) {
  const { employe, maintenant } = { ...p, ...ctx };
  if (!peut(employe.role, "validerEchange")) throw new ErreurRecompense("interdit");
  if (!p.qr.trim().startsWith("E1.")) throw new ErreurRecompense("pas_un_qr_echange");
  const echangeId = lireQrEchange(ctx.secretQr, p.qr);
  if (!echangeId) throw new ErreurRecompense("qr_invalide");

  return db.transaction(async (tx) => {
    // Verrou sur l'échange : deux serveurs qui scannent le même QR, un seul sert.
    const r = await tx.execute<{ id: string }>(sql`SELECT id FROM echanges WHERE id = ${echangeId} FOR UPDATE`);
    if (!r.rows.length) throw new ErreurRecompense("echange_introuvable");
    const [ligne] = await tx.select({ e: s.echanges, carte: s.cartes, rec: s.recompenses }).from(s.echanges)
      .innerJoin(s.cartes, eq(s.echanges.carteId, s.cartes.id))
      .innerJoin(s.recompenses, eq(s.echanges.recompenseId, s.recompenses.id))
      .where(eq(s.echanges.id, echangeId));
    const { e, carte, rec } = ligne;
    if (carte.commercantId !== employe.commercantId) throw new ErreurRecompense("autre_commerce");
    if (e.statut === "valide") throw new ErreurRecompense("deja_servi", { le: e.valideLe });
    if (e.statut === "annule") throw new ErreurRecompense("echange_annule");
    if (e.statut === "expire" || e.expireLe <= maintenant) throw new ErreurRecompense("echange_expire");

    if (rec.stock !== null) {
      const maj = await tx.update(s.recompenses).set({ stock: sql`${s.recompenses.stock} - 1` })
        .where(and(eq(s.recompenses.id, rec.id), sql`${s.recompenses.stock} > 0`)).returning({ id: s.recompenses.id });
      if (!maj.length) throw new ErreurRecompense("rupture");
    }
    try {
      await tx.insert(s.mouvements).values({
        carteId: carte.id, type: "echange", points: -e.prixPoints, echangeId: e.id,
        employeId: employe.id, boutiqueId: employe.boutiqueId, cleUnique: `echange-${e.id}`, creeLe: maintenant,
      });
    } catch (err) {
      if (contrainte(err).includes("solde_non_negatif")) throw new ErreurRecompense("solde_insuffisant");
      throw err;
    }
    await tx.update(s.echanges).set({ statut: "valide", valideParEmployeId: employe.id, valideLe: maintenant })
      .where(eq(s.echanges.id, e.id));
    const apres = (await tx.query.cartes.findFirst({ where: eq(s.cartes.id, carte.id) }))!;
    const client = (await tx.query.clients.findFirst({ where: eq(s.clients.id, carte.clientId) }))!;
    return {
      echangeId: e.id, recompense: { nom: rec.nom, nomAr: rec.nomAr }, points: e.prixPoints, solde: apres.solde,
      client: { prenom: client.prenom, telephoneFin: client.telephone.slice(-4) },
    };
  });
}

// ---------- Catalogue (patron) ----------

/** Corps des requêtes de création / modification d'une récompense. */
export const SchemaRecompense = z.object({
  nom: z.string().max(120), nomAr: z.string().max(120).nullable().optional(),
  prixPoints: z.number().int(), actif: z.boolean().optional(), stock: z.number().int().nullable().optional(),
});

export async function catalogue(db: Db, commercantId: string) {
  return db.select().from(s.recompenses).where(eq(s.recompenses.commercantId, commercantId))
    .orderBy(asc(s.recompenses.prixPoints));
}

export async function enregistrerRecompense(
  db: Db,
  p: { employe: Employe; id?: string; nom: string; nomAr?: string | null; prixPoints: number; actif?: boolean; stock?: number | null },
) {
  if (!peut(p.employe.role, "gererRecompenses")) throw new ErreurRecompense("interdit");
  const nom = p.nom.trim();
  if (nom.length < 2 || nom.length > 120 || !Number.isInteger(p.prixPoints) || p.prixPoints < 1 || p.prixPoints > 100_000
    || (p.stock != null && (!Number.isInteger(p.stock) || p.stock < 0))) {
    throw new ErreurRecompense("recompense_invalide");
  }
  const valeurs = { nom, nomAr: p.nomAr?.trim() || null, prixPoints: p.prixPoints, actif: p.actif ?? true, stock: p.stock ?? null };
  if (!p.id) {
    const [r] = await db.insert(s.recompenses).values({ commercantId: p.employe.commercantId, ...valeurs }).returning();
    return r;
  }
  // Modifier le prix ne touche pas les échanges en attente : leur prix est figé.
  const [r] = await db.update(s.recompenses).set(valeurs)
    .where(and(eq(s.recompenses.id, p.id), eq(s.recompenses.commercantId, p.employe.commercantId))).returning();
  if (!r) throw new ErreurRecompense("recompense_introuvable");
  return r;
}

// ---------- Tâches de nuit ----------

/** Échanges en attente dont les 5 minutes sont passées. */
export async function expirerEchanges(db: Db, maintenant: Date) {
  const r = await db.update(s.echanges).set({ statut: "expire" })
    .where(and(eq(s.echanges.statut, "en_attente"), lte(s.echanges.expireLe, maintenant))).returning({ id: s.echanges.id });
  return r.length;
}

/**
 * Expiration des points (doc : « un mouvement négatif créé chaque nuit ») :
 * une carte sans visite depuis `validite_mois` perd son solde. Chaque visite
 * (gain ou échange) repousse l'échéance, comme la validité glissante de Starbucks.
 */
export async function expirerPoints(db: Db, maintenant: Date) {
  const r = await db.execute<{ id: string; solde: number }>(sql`
    SELECT c.id, c.solde FROM cartes c JOIN regles_points r ON r.commercant_id = c.commercant_id
     WHERE c.solde > 0
       AND COALESCE(c.derniere_visite_le, c.cree_le) + make_interval(months => r.validite_mois) <= ${maintenant.toISOString()}::timestamptz`);
  const jour = maintenant.toISOString().slice(0, 10);
  let n = 0;
  for (const c of r.rows) {
    const ins = await db.insert(s.mouvements).values({
      carteId: c.id, type: "expiration", points: -c.solde, cleUnique: `expiration-${c.id}-${jour}`,
      note: "Points expirés (pas de visite)", creeLe: maintenant,
    }).onConflictDoNothing().returning({ id: s.mouvements.id }).catch((e) => {
      if (contrainte(e).includes("solde_non_negatif")) return []; // solde changé entre-temps : demain
      throw e;
    });
    n += ins.length;
  }
  return n;
}

/** Cartes dont les points expirent bientôt (Square : rappel 14 jours avant). L'envoi viendra avec le fournisseur SMS/WhatsApp. */
export async function cartesARappeler(db: Db, maintenant: Date) {
  const r = await db.execute<{ carte_id: string; telephone: string; prenom: string | null; solde: number; expire_le: Date; commerce: string }>(sql`
    SELECT c.id AS carte_id, cl.telephone, cl.prenom, c.solde, co.nom AS commerce,
           COALESCE(c.derniere_visite_le, c.cree_le) + make_interval(months => r.validite_mois) AS expire_le
      FROM cartes c
      JOIN regles_points r ON r.commercant_id = c.commercant_id
      JOIN clients cl ON cl.id = c.client_id
      JOIN commercants co ON co.id = c.commercant_id
     WHERE c.solde > 0 AND cl.bloque = false AND cl.supprime_le IS NULL
       AND COALESCE(c.derniere_visite_le, c.cree_le) + make_interval(months => r.validite_mois)
           BETWEEN ${maintenant.toISOString()}::timestamptz
               AND ${maintenant.toISOString()}::timestamptz + make_interval(days => r.rappel_expiration_jours)`);
  return r.rows;
}
