/**
 * Semaine 9 : droits du client (loi 09-08, articles 7 à 9) : accès à ses données
 * et suppression de son compte.
 *
 * Supprimer n'efface pas le registre des points (les commerces en ont besoin
 * pour leurs comptes) : le compte est rendu anonyme. Le numéro, le prénom, les
 * accords et les codes de carte disparaissent ; les mouvements restent, sans
 * plus rien qui permette de retrouver la personne.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";

/** Tout ce que la plateforme garde sur un client, dans un format lisible. */
export async function donneesDuClient(db: Db, clientId: string) {
  const client = await db.query.clients.findFirst({ where: eq(s.clients.id, clientId) });
  if (!client || client.supprimeLe) return null;
  const cartes = await db.select({ carte: s.cartes, commerce: s.commercants.nom }).from(s.cartes)
    .innerJoin(s.commercants, eq(s.commercants.id, s.cartes.commercantId))
    .where(eq(s.cartes.clientId, clientId)).orderBy(asc(s.cartes.creeLe));
  const resultat = [];
  for (const { carte, commerce } of cartes) {
    const mouvements = await db.select({
      date: s.mouvements.creeLe, type: s.mouvements.type, points: s.mouvements.points, montantDh: s.mouvements.montantDh,
    }).from(s.mouvements).where(eq(s.mouvements.carteId, carte.id)).orderBy(asc(s.mouvements.id));
    const echanges = await db.select({
      date: s.echanges.creeLe, recompense: s.recompenses.nom, prixPoints: s.echanges.prixPoints, statut: s.echanges.statut,
    }).from(s.echanges).innerJoin(s.recompenses, eq(s.recompenses.id, s.echanges.recompenseId))
      .where(eq(s.echanges.carteId, carte.id)).orderBy(asc(s.echanges.creeLe));
    resultat.push({
      commerce, inscritLe: carte.creeLe, solde: carte.solde, derniereVisite: carte.derniereVisiteLe,
      accordOffres: carte.accordOffres, accordOffresLe: carte.accordOffresLe, carteGoogleWallet: carte.walletDemandeeLe !== null,
      mouvements: mouvements.map((m) => ({ ...m, montantDh: m.montantDh ? Number(m.montantDh) : null })),
      echanges,
    });
  }
  return {
    exporteLe: new Date().toISOString(),
    client: {
      telephone: client.telephone, prenom: client.prenom, langue: client.langue, inscritLe: client.inscritLe,
      telephoneVerifieLe: client.telephoneVerifieLe,
    },
    cartes: resultat,
    note: "Aucune position n'est enregistrée. Les codes de connexion sont gardés hachés, 10 minutes, et ne figurent pas ici.",
  };
}

/** Rend le compte anonyme. Renvoie `false` s'il était déjà supprimé. */
export async function supprimerCompteClient(db: Db, p: { clientId: string; ip?: string }, ctx: { maintenant: Date }) {
  return db.transaction(async (tx) => {
    const [client] = await tx.select().from(s.clients)
      .where(and(eq(s.clients.id, p.clientId), isNull(s.clients.supprimeLe))).for("update");
    if (!client) return false;
    // Numéro remplacé par une valeur unique qui ne correspond à aucun téléphone :
    // la personne peut se réinscrire plus tard avec son vrai numéro.
    const anonyme = `x${client.id.replaceAll("-", "").slice(0, 15)}`;
    await tx.update(s.clients).set({
      telephone: anonyme, prenom: null, accordMarketing: false, accordMarketingLe: null, supprimeLe: ctx.maintenant,
    }).where(eq(s.clients.id, client.id));
    await tx.update(s.cartes).set({ accordOffres: false, accordOffresLe: ctx.maintenant, qrFixe: null, walletDemandeeLe: null })
      .where(eq(s.cartes.clientId, client.id));
    await tx.update(s.sessions).set({ revoqueLe: ctx.maintenant })
      .where(and(eq(s.sessions.clientId, client.id), isNull(s.sessions.revoqueLe)));
    await tx.delete(s.codesVerification).where(eq(s.codesVerification.telephone, client.telephone));
    await tx.insert(s.journal).values({
      acteur: `client:${client.id}`, action: "client.supprime", cible: `client:${client.id}`, adresseIp: p.ip, creeLe: ctx.maintenant,
    });
    return true;
  });
}
