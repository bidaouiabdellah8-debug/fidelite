/**
 * Semaine 6 : console administrateur (Abdo).
 * - connexion par identifiant + mot de passe, 5 essais puis 15 min de blocage ;
 * - liste des commerces avec leur activité, création, suspension, formule ;
 * - tableau de bord de la plateforme et journal des actions sensibles.
 *
 * Chaque action est écrite dans `journal` avec l'acteur « admin:<id> ».
 */
import { and, count, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { hacherPin, verifierMotDePasse, PIN_REGEX } from "@/lib/pin";
import { normaliserTelephoneMaroc } from "@/lib/telephone";
import { jetonAleatoire, sha256 } from "@/lib/secret";
import { revoquerSessionsEmployes } from "./comptes";
import { FUSEAU } from "./points";

export const LIMITES_ADMIN = { echecsMax: 5, blocageMin: 15, sessionHeures: 8 };

export class ErreurAdmin extends Error {
  constructor(public code: "identifiants_incorrects" | "bloque" | "commerce_introuvable" | "slug_pris" | "commerce_invalide", public details: Record<string, unknown> = {}) {
    super(code);
  }
}

type Ctx = { maintenant: Date; ip?: string; appareil?: string };
const trace = (db: Pick<Db, "insert">, adminId: string, action: string, cible: string, details: unknown, ctx: Ctx) =>
  db.insert(s.journal).values({
    acteur: `admin:${adminId}`, action, cible, details, adresseIp: ctx.ip, appareil: ctx.appareil?.slice(0, 300), creeLe: ctx.maintenant,
  });

export async function connecterAdmin(db: Db, p: { identifiant: string; motDePasse: string }, ctx: Ctx) {
  const identifiant = p.identifiant.trim().toLowerCase();
  const cible = `admin:${identifiant.slice(0, 40)}`;
  const depuis = new Date(ctx.maintenant.getTime() - LIMITES_ADMIN.blocageMin * 60_000);
  const [{ n }] = await db.select({ n: count() }).from(s.journal)
    .where(and(eq(s.journal.action, "admin.echec_connexion"), eq(s.journal.cible, cible), gt(s.journal.creeLe, depuis)));
  if (n >= LIMITES_ADMIN.echecsMax) throw new ErreurAdmin("bloque", { minutes: LIMITES_ADMIN.blocageMin });

  const admin = await db.query.administrateurs.findFirst({ where: eq(s.administrateurs.identifiant, identifiant) });
  // On vérifie toujours un hachage, même sans compte, pour ne pas révéler les identifiants par le temps de réponse.
  const ok = verifierMotDePasse(p.motDePasse, admin?.motDePasseHash ?? FAUX_HACHAGE) && !!admin?.actif;
  if (!ok || !admin) {
    await db.insert(s.journal).values({
      acteur: "inconnu", action: "admin.echec_connexion", cible, adresseIp: ctx.ip, appareil: ctx.appareil?.slice(0, 300), creeLe: ctx.maintenant,
    });
    throw new ErreurAdmin("identifiants_incorrects");
  }
  const jeton = jetonAleatoire();
  const expireLe = new Date(ctx.maintenant.getTime() + LIMITES_ADMIN.sessionHeures * 3_600_000);
  await db.insert(s.sessions).values({
    jetonHash: sha256(jeton), type: "admin", administrateurId: admin.id, appareil: ctx.appareil?.slice(0, 300),
    adresseIp: ctx.ip, expireLe, creeLe: ctx.maintenant,
  });
  await trace(db, admin.id, "admin.connecte", cible, null, ctx);
  return { jeton, expireLe, admin: { id: admin.id, nom: admin.nom } };
}

const FAUX_HACHAGE = hacherPin("0000");

// ---------- Tableau de bord ----------

export async function tableauDeBord(db: Db, maintenant: Date) {
  const m = maintenant.toISOString();
  const { rows: [r] } = await db.execute<{
    essai: number; actifs: number; suspendus: number; clients: number; cartes: number;
    gains_jour: number; gains_30j: number; points_30j: number; echanges_30j: number; alertes: number;
  }>(sql`
    WITH jour AS (SELECT (date_trunc('day', ${m}::timestamptz AT TIME ZONE ${FUSEAU}) AT TIME ZONE ${FUSEAU}) AS debut)
    SELECT (SELECT count(*)::int FROM commercants WHERE statut = 'essai') AS essai,
           (SELECT count(*)::int FROM commercants WHERE statut = 'actif') AS actifs,
           (SELECT count(*)::int FROM commercants WHERE statut = 'suspendu') AS suspendus,
           (SELECT count(*)::int FROM clients WHERE supprime_le IS NULL) AS clients,
           (SELECT count(*)::int FROM cartes) AS cartes,
           (SELECT count(*)::int FROM mouvements m, jour WHERE m.type = 'gain' AND m.cree_le >= jour.debut AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)) AS gains_jour,
           (SELECT count(*)::int FROM mouvements m WHERE m.type = 'gain' AND m.cree_le >= ${m}::timestamptz - interval '30 days' AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)) AS gains_30j,
           (SELECT COALESCE(sum(m.points), 0)::int FROM mouvements m WHERE m.type = 'gain' AND m.cree_le >= ${m}::timestamptz - interval '30 days' AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)) AS points_30j,
           (SELECT count(*)::int FROM echanges WHERE statut = 'valide' AND valide_le >= ${m}::timestamptz - interval '30 days') AS echanges_30j,
           (SELECT count(*)::int FROM alertes WHERE traitee_le IS NULL) AS alertes`);
  return {
    commerces: { essai: r.essai, actifs: r.actifs, suspendus: r.suspendus },
    clients: r.clients, cartes: r.cartes, gainsAujourdhui: r.gains_jour,
    trenteJours: { gains: r.gains_30j, points: r.points_30j, echanges: r.echanges_30j },
    alertesOuvertes: r.alertes,
  };
}

// ---------- Commerces ----------

export async function listerCommerces(db: Db, maintenant: Date) {
  const { rows } = await db.execute<{
    id: string; nom: string; slug: string; ville: string; quartier: string | null; type: string; formule: string; statut: string;
    cree_le: string; clients: number; gains_30j: number; derniere_activite: string | null; alertes: number;
  }>(sql`
    SELECT co.id, co.nom, co.slug, co.ville, co.quartier, co.type::text, co.formule::text, co.statut::text, co.cree_le,
           (SELECT count(*)::int FROM cartes c WHERE c.commercant_id = co.id) AS clients,
           (SELECT count(*)::int FROM mouvements m JOIN cartes c ON c.id = m.carte_id
             WHERE c.commercant_id = co.id AND m.type = 'gain' AND m.cree_le >= ${maintenant.toISOString()}::timestamptz - interval '30 days'
               AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)) AS gains_30j,
           (SELECT max(m.cree_le) FROM mouvements m JOIN cartes c ON c.id = m.carte_id WHERE c.commercant_id = co.id) AS derniere_activite,
           (SELECT count(*)::int FROM alertes a WHERE a.commercant_id = co.id AND a.traitee_le IS NULL) AS alertes
      FROM commercants co ORDER BY co.cree_le DESC`);
  return rows.map((r) => ({
    id: r.id, nom: r.nom, slug: r.slug, ville: r.ville, quartier: r.quartier, type: r.type, formule: r.formule, statut: r.statut,
    creeLe: new Date(r.cree_le).toISOString(), clients: r.clients, gains30j: r.gains_30j,
    derniereActivite: r.derniere_activite ? new Date(r.derniere_activite).toISOString() : null, alertes: r.alertes,
  }));
}

export const SchemaNouveauCommerce = z.object({
  nom: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).min(3).max(80),
  ville: z.string().trim().min(2).max(80),
  quartier: z.string().trim().max(80).optional(),
  type: z.enum(s.typeCommerceEnum.enumValues).default("cafe"),
  formule: z.enum(s.formuleEnum.enumValues).default("decouverte"),
  telephone: z.string().optional(),
  patronNom: z.string().trim().min(2).max(80),
  patronPin: z.string().regex(PIN_REGEX),
});
export type NouveauCommerce = z.input<typeof SchemaNouveauCommerce>;

/** Crée le commerce, ses règles par défaut, une boutique et le compte du patron. */
export async function creerCommerce(db: Db, adminId: string, entree: NouveauCommerce, ctx: Ctx) {
  const r = SchemaNouveauCommerce.safeParse(entree);
  if (!r.success) throw new ErreurAdmin("commerce_invalide", { champ: String(r.error.issues[0]?.path[0] ?? "") });
  const p = r.data;
  const telephone = p.telephone ? normaliserTelephoneMaroc(p.telephone) : null;
  if (p.telephone && !telephone) throw new ErreurAdmin("commerce_invalide", { champ: "telephone" });
  if (await db.query.commercants.findFirst({ where: eq(s.commercants.slug, p.slug) })) throw new ErreurAdmin("slug_pris");

  return db.transaction(async (tx) => {
    const [c] = await tx.insert(s.commercants).values({
      nom: p.nom, slug: p.slug, ville: p.ville, quartier: p.quartier || null, type: p.type, formule: p.formule,
      telephoneContact: telephone, creeLe: ctx.maintenant,
    }).returning();
    await tx.insert(s.reglesPoints).values({ commercantId: c.id });
    const [b] = await tx.insert(s.boutiques).values({ commercantId: c.id, nom: p.nom }).returning();
    const [patron] = await tx.insert(s.employes).values({ boutiqueId: b.id, nom: p.patronNom, role: "patron", pinHash: hacherPin(p.patronPin) }).returning();
    await tx.insert(s.abonnements).values({
      commercantId: c.id, formule: p.formule, debut: ctx.maintenant.toISOString().slice(0, 10),
      statutPaiement: p.formule === "decouverte" ? "gratuit" : "en_attente",
    });
    await trace(tx, adminId, "commerce.cree", `commercant:${c.id}`, { nom: c.nom, slug: c.slug, formule: c.formule, patron: patron.nom }, ctx);
    return { id: c.id, slug: c.slug };
  }).catch((e) => {
    // Deux créations en même temps avec la même adresse : la contrainte unique tranche.
    if ((e as { cause?: { code?: string } }).cause?.code === "23505" || (e as { code?: string }).code === "23505") throw new ErreurAdmin("slug_pris");
    throw e;
  });
}

export async function modifierCommerce(
  db: Db, adminId: string,
  p: { commercantId: string; statut?: (typeof s.statutCommercantEnum.enumValues)[number]; formule?: (typeof s.formuleEnum.enumValues)[number] },
  ctx: Ctx,
) {
  const avant = await db.query.commercants.findFirst({ where: eq(s.commercants.id, p.commercantId) });
  if (!avant) throw new ErreurAdmin("commerce_introuvable");
  const changements = { ...(p.statut && { statut: p.statut }), ...(p.formule && { formule: p.formule }) };
  if (!Object.keys(changements).length) return avant;
  const [apres] = await db.update(s.commercants).set(changements).where(eq(s.commercants.id, p.commercantId)).returning();

  let sessionsFermees = 0;
  if (p.statut === "suspendu" && avant.statut !== "suspendu") {
    // Suspendre ferme tout de suite les caisses ouvertes du commerce.
    const employes = await db.select({ id: s.employes.id }).from(s.employes)
      .innerJoin(s.boutiques, eq(s.boutiques.id, s.employes.boutiqueId)).where(eq(s.boutiques.commercantId, p.commercantId));
    sessionsFermees = await revoquerSessionsEmployes(db, employes.map((e) => e.id), ctx.maintenant);
  }
  if (p.formule && p.formule !== avant.formule) {
    await db.insert(s.abonnements).values({
      commercantId: p.commercantId, formule: p.formule, debut: ctx.maintenant.toISOString().slice(0, 10),
      statutPaiement: p.formule === "decouverte" ? "gratuit" : "en_attente",
    });
  }
  await trace(db, adminId, "commerce.modifie", `commercant:${p.commercantId}`, {
    avant: { statut: avant.statut, formule: avant.formule }, apres: changements, sessionsFermees,
  }, ctx);
  return apres;
}

// ---------- Journal ----------

export async function lireJournal(db: Db, p: { limite?: number } = {}) {
  return db.select({
    id: s.journal.id, acteur: s.journal.acteur, action: s.journal.action, cible: s.journal.cible,
    details: s.journal.details, creeLe: s.journal.creeLe,
  }).from(s.journal).orderBy(desc(s.journal.id)).limit(Math.min(p.limite ?? 100, 500));
}
