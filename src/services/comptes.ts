/**
 * Semaine 2 : comptes.
 * - Client : inscription / connexion par code à 6 chiffres (SMS ou WhatsApp).
 * - Employé : connexion par PIN, rôle patron ou serveur.
 * - Sessions côté serveur, révocables.
 *
 * Toutes les fonctions reçoivent l'heure courante (`maintenant`) pour être testables.
 */
import { randomInt } from "node:crypto";
import { and, count, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { normaliserTelephoneMaroc } from "@/lib/telephone";
import { PIN_REGEX, hacherPin, verifierPin } from "@/lib/pin";
import type { Canal, EnvoyeurCode } from "@/lib/envoi-code";
import { egalConstant, hmac, jetonAleatoire, sha256 } from "@/lib/secret";
import { peut, type Role } from "@/lib/droits";

export const LIMITES = {
  codeValiditeMin: 10,
  delaiEntreCodesSec: 60,
  codesParHeure: 5,
  essaisParCode: 5,
  blocageMin: 15,
  echecsPinMax: 5,
  sessionClientJours: 90,
  sessionEmployeHeures: 14,
};

export class ErreurCompte extends Error {
  constructor(
    public code:
      | "telephone_invalide" | "trop_tot" | "trop_de_codes" | "bloque" | "compte_bloque"
      | "code_expire" | "code_incorrect" | "commerce_introuvable" | "employe_introuvable" | "interdit" | "pin_invalide"
      | "pin_incorrect" | "pin_deja_utilise",
    public details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const min = (d: Date, minutes: number) => new Date(d.getTime() + minutes * 60_000);
const hacherCode = (secret: string, telephone: string, code: string) => hmac(secret, `${telephone}:${code}`);

// ---------- Codes de vérification (client) ----------

export async function demanderCode(
  db: Db,
  p: { telephone: string; canal?: Canal; langue?: "fr" | "ar"; ip?: string },
  /** `sansLimiteEnvoi` : mode essai seulement, aucun SMS payant ne part. */
  ctx: { maintenant: Date; secret: string; envoyeur: EnvoyeurCode; sansLimiteEnvoi?: boolean },
) {
  const telephone = normaliserTelephoneMaroc(p.telephone);
  if (!telephone) throw new ErreurCompte("telephone_invalide");
  const { maintenant } = ctx;

  const client = await db.query.clients.findFirst({ where: eq(s.clients.telephone, telephone) });
  if (client?.bloque) throw new ErreurCompte("compte_bloque");

  const recents = await db.select().from(s.codesVerification)
    .where(and(eq(s.codesVerification.telephone, telephone), gt(s.codesVerification.creeLe, min(maintenant, -60))))
    .orderBy(desc(s.codesVerification.creeLe));

  const bloqueJusqua = blocageEnCours(recents, maintenant);
  if (bloqueJusqua) throw new ErreurCompte("bloque", { jusqua: bloqueJusqua });
  if (!ctx.sansLimiteEnvoi) {
    if (recents[0] && maintenant.getTime() - recents[0].creeLe.getTime() < LIMITES.delaiEntreCodesSec * 1000) {
      throw new ErreurCompte("trop_tot", { attendreSec: LIMITES.delaiEntreCodesSec });
    }
    if (recents.length >= LIMITES.codesParHeure) throw new ErreurCompte("trop_de_codes");
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const canal = p.canal ?? "sms";
  const expireLe = min(maintenant, LIMITES.codeValiditeMin);
  await db.insert(s.codesVerification).values({
    telephone, canal, codeHash: hacherCode(ctx.secret, telephone, code), expireLe, adresseIp: p.ip, creeLe: maintenant,
  });
  await ctx.envoyeur.envoyer(telephone, code, canal, p.langue ?? client?.langue ?? "fr");
  return { telephone, expireLe };
}

/** Un code ayant atteint 5 essais bloque le numéro 15 minutes. */
function blocageEnCours(codes: (typeof s.codesVerification.$inferSelect)[], maintenant: Date): Date | null {
  for (const c of codes) {
    if (c.essais >= LIMITES.essaisParCode) {
      const fin = min(c.creeLe, LIMITES.blocageMin);
      if (fin > maintenant) return fin;
    }
  }
  return null;
}

export async function verifierCode(
  db: Db,
  p: {
    telephone: string; code: string; prenom?: string; accordMarketing?: boolean;
    langue?: "fr" | "ar"; commerceSlug?: string; appareil?: string; ip?: string;
  },
  ctx: { maintenant: Date; secret: string },
) {
  const telephone = normaliserTelephoneMaroc(p.telephone);
  if (!telephone) throw new ErreurCompte("telephone_invalide");
  const { maintenant } = ctx;

  const recents = await db.select().from(s.codesVerification)
    .where(and(eq(s.codesVerification.telephone, telephone), gt(s.codesVerification.creeLe, min(maintenant, -60))))
    .orderBy(desc(s.codesVerification.creeLe));
  const bloqueJusqua = blocageEnCours(recents, maintenant);
  if (bloqueJusqua) throw new ErreurCompte("bloque", { jusqua: bloqueJusqua });

  const dernier = recents[0];
  if (!dernier || dernier.utiliseLe || dernier.expireLe <= maintenant) throw new ErreurCompte("code_expire");

  if (!/^\d{6}$/.test(p.code) || !egalConstant(hacherCode(ctx.secret, telephone, p.code), dernier.codeHash)) {
    // Incrément atomique : deux essais simultanés comptent bien pour deux.
    const [maj] = await db.update(s.codesVerification)
      .set({ essais: sql`${s.codesVerification.essais} + 1` })
      .where(eq(s.codesVerification.id, dernier.id))
      .returning({ essais: s.codesVerification.essais });
    const restants = LIMITES.essaisParCode - maj.essais;
    if (restants <= 0) throw new ErreurCompte("bloque", { jusqua: min(dernier.creeLe, LIMITES.blocageMin) });
    throw new ErreurCompte("code_incorrect", { essaisRestants: restants });
  }

  return db.transaction(async (tx) => {
    // Usage unique, même si deux requêtes arrivent en même temps.
    const consomme = await tx.update(s.codesVerification).set({ utiliseLe: maintenant })
      .where(and(eq(s.codesVerification.id, dernier.id), isNull(s.codesVerification.utiliseLe)))
      .returning({ id: s.codesVerification.id });
    if (consomme.length === 0) throw new ErreurCompte("code_expire");

    const prenom = p.prenom?.trim().slice(0, 80) || null;
    const accord = p.accordMarketing === true;
    const [cree] = await tx.insert(s.clients).values({
      telephone, prenom, langue: p.langue ?? "fr", telephoneVerifieLe: maintenant, inscritLe: maintenant,
      accordMarketing: accord, accordMarketingLe: accord ? maintenant : null,
    }).onConflictDoNothing({ target: s.clients.telephone }).returning();
    const nouveauClient = Boolean(cree);
    const client = cree ?? (await tx.query.clients.findFirst({ where: eq(s.clients.telephone, telephone) }))!;
    if (client.bloque) throw new ErreurCompte("compte_bloque");
    if (!nouveauClient) {
      await tx.update(s.clients).set({
        telephoneVerifieLe: maintenant,
        ...(prenom && !client.prenom ? { prenom } : {}),
      }).where(eq(s.clients.id, client.id));
    }

    let carte: { id: string; bonus: number } | null = null;
    if (p.commerceSlug) {
      carte = await rejoindreCommerce(tx as unknown as Db, client.id, p.commerceSlug, maintenant);
      // La case porte sur « ce commerce » : l'accord est enregistré sur cette carte seulement.
      // Case non cochée par un client déjà inscrit : on ne retire pas un accord donné avant.
      if (accord) {
        await tx.update(s.cartes).set({ accordOffres: true, accordOffresLe: maintenant })
          .where(and(eq(s.cartes.id, carte.id), eq(s.cartes.accordOffres, false)));
      }
    }

    const jeton = jetonAleatoire();
    await tx.insert(s.sessions).values({
      jetonHash: sha256(jeton), type: "client", clientId: client.id, appareil: p.appareil?.slice(0, 300),
      adresseIp: p.ip, expireLe: min(maintenant, LIMITES.sessionClientJours * 24 * 60), creeLe: maintenant,
    });
    await tx.insert(s.journal).values({
      acteur: `client:${client.id}`, action: nouveauClient ? "client.inscrit" : "client.connecte",
      cible: carte ? `carte:${carte.id}` : null,
      details: { accordOffres: accord }, adresseIp: p.ip, appareil: p.appareil?.slice(0, 300),
    });
    return { jeton, clientId: client.id, nouveauClient, carte };
  });
}

/** Crée la carte du client chez ce commerce (une seule fois) et donne le bonus de bienvenue. */
export async function rejoindreCommerce(db: Db, clientId: string, slug: string, maintenant: Date) {
  const commerce = await db.query.commercants.findFirst({ where: eq(s.commercants.slug, slug) });
  if (!commerce || commerce.statut === "suspendu") throw new ErreurCompte("commerce_introuvable");
  return rejoindreCommerceParId(db, clientId, commerce.id, maintenant);
}

export async function rejoindreCommerceParId(db: Db, clientId: string, commercantId: string, maintenant: Date) {
  const commerce = { id: commercantId };
  const [creee] = await db.insert(s.cartes).values({ clientId, commercantId: commerce.id, creeLe: maintenant })
    .onConflictDoNothing().returning();
  const carte = creee ?? (await db.query.cartes.findFirst({
    where: and(eq(s.cartes.clientId, clientId), eq(s.cartes.commercantId, commerce.id)),
  }))!;
  let bonus = 0;
  if (creee) {
    const regles = await db.query.reglesPoints.findFirst({ where: eq(s.reglesPoints.commercantId, commerce.id) });
    if (regles && regles.bonusBienvenue > 0) {
      const ins = await db.insert(s.mouvements).values({
        carteId: carte.id, type: "bonus", points: regles.bonusBienvenue,
        cleUnique: `bienvenue-${carte.id}`, note: "Bonus de bienvenue", creeLe: maintenant,
      }).onConflictDoNothing().returning();
      if (ins.length) bonus = regles.bonusBienvenue;
    }
  }
  return { id: carte.id, bonus };
}

// ---------- Employés (PIN) ----------

export async function creerEmploye(db: Db, p: { boutiqueId: string; nom: string; pin: string; role: Role }) {
  if (!PIN_REGEX.test(p.pin)) throw new ErreurCompte("pin_invalide");
  const boutique = await db.query.boutiques.findFirst({ where: eq(s.boutiques.id, p.boutiqueId) });
  if (!boutique) throw new ErreurCompte("commerce_introuvable");
  // Le PIN identifie l'employé : il doit être unique dans le commerce.
  for (const e of await employesActifs(db, boutique.commercantId)) {
    if (verifierPin(p.pin, e.pinHash)) throw new ErreurCompte("pin_deja_utilise");
  }
  const [employe] = await db.insert(s.employes).values({
    boutiqueId: p.boutiqueId, nom: p.nom.trim().slice(0, 80), role: p.role, pinHash: hacherPin(p.pin),
  }).returning();
  return employe;
}

async function employesActifs(db: Db, commercantId: string) {
  return db.select({ employe: s.employes }).from(s.employes)
    .innerJoin(s.boutiques, eq(s.employes.boutiqueId, s.boutiques.id))
    .where(and(eq(s.boutiques.commercantId, commercantId), eq(s.employes.actif, true), eq(s.boutiques.active, true)))
    .then((r) => r.map((x) => x.employe));
}

type Gerant = { id: string; role: Role; boutiqueId: string; commercantId: string };

/** L'équipe du commerce, patron en premier (jamais les PIN). */
export async function listerEquipe(db: Db, patron: Gerant) {
  if (!peut(patron.role, "gererEmployes")) throw new ErreurCompte("interdit");
  return (await employesActifs(db, patron.commercantId))
    .sort((a, b) => a.role.localeCompare(b.role) || a.creeLe.getTime() - b.creeLe.getTime())
    .map((e) => ({ id: e.id, nom: e.nom, role: e.role }));
}

/** Le patron ajoute un serveur à sa boutique (jamais un autre patron). */
export async function ajouterServeur(db: Db, p: { patron: Gerant; nom: string; pin: string }) {
  if (!peut(p.patron.role, "gererEmployes")) throw new ErreurCompte("interdit");
  const e = await creerEmploye(db, { boutiqueId: p.patron.boutiqueId, nom: p.nom, pin: p.pin, role: "serveur" });
  await db.insert(s.journal).values({ acteur: `employe:${p.patron.id}`, action: "employe.ajoute", cible: `employe:${e.id}` });
  return { id: e.id, nom: e.nom, role: e.role };
}

/** Le patron retire un serveur : son PIN ne marche plus et ses appareils sont déconnectés. L'historique reste. */
export async function retirerServeur(db: Db, p: { patron: Gerant; employeId: string }, ctx: { maintenant: Date }) {
  if (!peut(p.patron.role, "gererEmployes")) throw new ErreurCompte("interdit");
  const cible = (await employesActifs(db, p.patron.commercantId)).find((e) => e.id === p.employeId && e.role === "serveur");
  if (!cible) throw new ErreurCompte("employe_introuvable");
  await db.update(s.employes).set({ actif: false }).where(eq(s.employes.id, cible.id));
  await revoquerSessionsEmployes(db, [cible.id], ctx.maintenant);
  await db.insert(s.journal).values({ acteur: `employe:${p.patron.id}`, action: "employe.retire", cible: `employe:${cible.id}` });
}

export async function connecterEmploye(
  db: Db,
  p: { commerceSlug: string; pin: string; appareil?: string; ip?: string },
  ctx: { maintenant: Date },
) {
  const { maintenant } = ctx;
  const commerce = await db.query.commercants.findFirst({ where: eq(s.commercants.slug, p.commerceSlug) });
  if (!commerce || commerce.statut === "suspendu") throw new ErreurCompte("commerce_introuvable");

  const [{ n }] = await db.select({ n: count() }).from(s.echecsPin)
    .where(and(eq(s.echecsPin.commercantId, commerce.id), gt(s.echecsPin.creeLe, min(maintenant, -LIMITES.blocageMin))));
  if (n >= LIMITES.echecsPinMax) throw new ErreurCompte("bloque", { minutes: LIMITES.blocageMin });

  const employe = PIN_REGEX.test(p.pin)
    ? (await employesActifs(db, commerce.id)).find((e) => verifierPin(p.pin, e.pinHash))
    : undefined;
  if (!employe) {
    await db.insert(s.echecsPin).values({ commercantId: commerce.id, adresseIp: p.ip, creeLe: maintenant });
    await db.insert(s.journal).values({ acteur: "inconnu", action: "employe.pin_incorrect", cible: `commercant:${commerce.id}`, adresseIp: p.ip, appareil: p.appareil?.slice(0, 300) });
    throw new ErreurCompte("pin_incorrect", { essaisRestants: Math.max(0, LIMITES.echecsPinMax - n - 1) });
  }

  const jeton = jetonAleatoire();
  await db.insert(s.sessions).values({
    jetonHash: sha256(jeton), type: "employe", employeId: employe.id, appareil: p.appareil?.slice(0, 300),
    adresseIp: p.ip, expireLe: min(maintenant, LIMITES.sessionEmployeHeures * 60), creeLe: maintenant,
  });
  await db.insert(s.journal).values({ acteur: `employe:${employe.id}`, action: "employe.connecte", cible: `commercant:${commerce.id}`, adresseIp: p.ip, appareil: p.appareil?.slice(0, 300) });
  return { jeton, employe: { id: employe.id, nom: employe.nom, role: employe.role }, commerce: { id: commerce.id, nom: commerce.nom } };
}

// ---------- Sessions ----------

export type SessionLue =
  | { type: "client"; sessionId: string; client: { id: string; prenom: string | null; telephone: string } }
  | { type: "employe"; sessionId: string; employe: { id: string; nom: string; role: Role; boutiqueId: string; commercantId: string; commerceNom: string } }
  | { type: "admin"; sessionId: string; admin: { id: string; nom: string; identifiant: string } };

export async function lireSession(db: Db, jeton: string | undefined, maintenant: Date): Promise<SessionLue | null> {
  if (!jeton) return null;
  const session = await db.query.sessions.findFirst({
    where: and(eq(s.sessions.jetonHash, sha256(jeton)), isNull(s.sessions.revoqueLe), gt(s.sessions.expireLe, maintenant)),
  });
  if (!session) return null;

  if (session.type === "client" && session.clientId) {
    const client = await db.query.clients.findFirst({ where: eq(s.clients.id, session.clientId) });
    if (!client || client.bloque || client.supprimeLe) return null;
    return { type: "client", sessionId: session.id, client: { id: client.id, prenom: client.prenom, telephone: client.telephone } };
  }
  if (session.type === "employe" && session.employeId) {
    const [ligne] = await db.select({ e: s.employes, b: s.boutiques, c: s.commercants }).from(s.employes)
      .innerJoin(s.boutiques, eq(s.employes.boutiqueId, s.boutiques.id))
      .innerJoin(s.commercants, eq(s.boutiques.commercantId, s.commercants.id))
      .where(and(eq(s.employes.id, session.employeId), eq(s.employes.actif, true), ne(s.commercants.statut, "suspendu")));
    if (!ligne) return null;
    return {
      type: "employe", sessionId: session.id,
      employe: { id: ligne.e.id, nom: ligne.e.nom, role: ligne.e.role, boutiqueId: ligne.b.id, commercantId: ligne.c.id, commerceNom: ligne.c.nom },
    };
  }
  if (session.type === "admin" && session.administrateurId) {
    const a = await db.query.administrateurs.findFirst({ where: eq(s.administrateurs.id, session.administrateurId) });
    if (!a || !a.actif) return null;
    return { type: "admin", sessionId: session.id, admin: { id: a.id, nom: a.nom, identifiant: a.identifiant } };
  }
  return null;
}

export async function revoquerSession(db: Db, jeton: string, maintenant: Date) {
  await db.update(s.sessions).set({ revoqueLe: maintenant })
    .where(and(eq(s.sessions.jetonHash, sha256(jeton)), isNull(s.sessions.revoqueLe)));
}

/** Déconnexion à distance de tous les appareils d'un ou plusieurs employés (téléphone volé, départ). */
export async function revoquerSessionsEmployes(db: Db, employeIds: string[], maintenant: Date) {
  if (!employeIds.length) return 0;
  const r = await db.update(s.sessions).set({ revoqueLe: maintenant })
    .where(and(inArray(s.sessions.employeId, employeIds), isNull(s.sessions.revoqueLe))).returning({ id: s.sessions.id });
  return r.length;
}
