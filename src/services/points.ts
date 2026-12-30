/**
 * Semaines 3-4 : gagner des points et annuler une erreur.
 *
 * Le serveur scanne le QR du client (ou tape son numéro) et le montant ;
 * tout le reste est vérifié ici, dans une transaction avec la carte verrouillée,
 * pour que deux scans simultanés ne contournent pas les plafonds.
 */
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import { calculerPoints } from "@/lib/points";
import { estQrFixe, lireQrClient, nouveauQrFixe } from "@/lib/qr";
import { normaliserTelephoneMaroc } from "@/lib/telephone";
import { sha256 } from "@/lib/secret";
import { rejoindreCommerceParId } from "./comptes";

/**
 * Semaine 8 : caisse hors connexion. Un gain scanné sans réseau est gardé sur le
 * téléphone et envoyé au retour du réseau avec l'heure du scan (`scanneLe`). Le QR
 * est vérifié à cette heure-là ; chaque QR signé ne rapporte qu'une seule fois.
 */
export const HORS_CONNEXION_MAX_H = 12;

export const FUSEAU = "Africa/Casablanca";

export class ErreurPoints extends Error {
  constructor(
    public code:
      | "interdit" | "qr_invalide" | "qr_expire" | "telephone_invalide" | "client_inconnu" | "compte_bloque"
      | "montant_invalide" | "sous_minimum" | "au_dessus_plafond" | "trop_rapproche" | "plafond_jour"
      | "commerce_inactif" | "mouvement_introuvable" | "annulation_impossible" | "deja_annule"
      | "hors_journee" | "solde_insuffisant" | "qr_deja_utilise" | "hors_connexion_trop_ancien",
    public details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export type Employe = { id: string; role: "patron" | "serveur"; boutiqueId: string; commercantId: string };

type Identification = { qr: string } | { telephone: string };

async function identifierClient(db: Db, id: Identification, secretQr: string, maintenant: Date, commercantId: string) {
  let client;
  if ("qr" in id && estQrFixe(id.qr)) {
    // Code fixe de carte Wallet : valable uniquement chez le commerce de cette carte.
    const carte = await db.query.cartes.findFirst({ where: eq(s.cartes.qrFixe, id.qr.trim()) });
    if (!carte || carte.commercantId !== commercantId) throw new ErreurPoints("qr_invalide");
    client = await db.query.clients.findFirst({ where: eq(s.clients.id, carte.clientId) });
  } else if ("qr" in id) {
    const lu = lireQrClient(secretQr, id.qr, maintenant);
    if (!lu.ok) throw new ErreurPoints(lu.raison);
    client = await db.query.clients.findFirst({ where: eq(s.clients.id, lu.clientId) });
  } else {
    const tel = normaliserTelephoneMaroc(id.telephone);
    if (!tel) throw new ErreurPoints("telephone_invalide");
    client = await db.query.clients.findFirst({ where: eq(s.clients.telephone, tel) });
  }
  if (!client || client.supprimeLe) throw new ErreurPoints("client_inconnu");
  if (client.bloque) throw new ErreurPoints("compte_bloque");
  return client;
}

/** Début de la journée en cours au Maroc, pour les plafonds et l'annulation « du jour ». */
const debutJournee = (maintenant: Date) =>
  sql`(date_trunc('day', ${maintenant.toISOString()}::timestamptz AT TIME ZONE ${FUSEAU}) AT TIME ZONE ${FUSEAU})`;

export async function crediterPoints(
  db: Db,
  p: { employe: Employe; identification: Identification; montantDh: number; cleUnique: string; scanneLe?: Date },
  ctx: { maintenant: Date; secretQr: string },
) {
  const { employe, maintenant } = { ...p, ...ctx };
  if (!peut(employe.role, "donnerPoints")) throw new ErreurPoints("interdit");
  if (!/^[\w-]{8,64}$/.test(p.cleUnique)) throw new ErreurPoints("montant_invalide");
  // Heure à laquelle le QR a été lu : maintenant, ou plus tôt pour un gain fait hors connexion.
  const lecture = p.scanneLe ?? maintenant;
  if (p.scanneLe) {
    const ecart = maintenant.getTime() - p.scanneLe.getTime();
    if (ecart > HORS_CONNEXION_MAX_H * 3_600_000 || ecart < -60_000) {
      throw new ErreurPoints("hors_connexion_trop_ancien", { heures: HORS_CONNEXION_MAX_H });
    }
  }

  // Rejeu (connexion coupée, double clic) : on renvoie le résultat déjà enregistré.
  const deja = await db.query.mouvements.findFirst({ where: eq(s.mouvements.cleUnique, p.cleUnique) });
  if (deja) return resultat(db, deja, true);

  const commerce = await db.query.commercants.findFirst({ where: eq(s.commercants.id, employe.commercantId) });
  if (!commerce || commerce.statut === "suspendu") throw new ErreurPoints("commerce_inactif");
  const regles = await db.query.reglesPoints.findFirst({ where: eq(s.reglesPoints.commercantId, commerce.id) });
  if (!regles) throw new ErreurPoints("commerce_inactif");

  const calcul = calculerPoints(p.montantDh, {
    mode: regles.mode, pointsParDirham: Number(regles.pointsParDirham), pointsParVisite: regles.pointsParVisite,
    minimumAchatDh: Number(regles.minimumAchatDh), plafondTicketDh: Number(regles.plafondTicketDh),
  });
  if (!calcul.ok) {
    throw new ErreurPoints(calcul.raison, { minimum: Number(regles.minimumAchatDh), plafond: Number(regles.plafondTicketDh) });
  }

  const client = await identifierClient(db, p.identification, ctx.secretQr, lecture, commerce.id);
  // Empreinte du QR signé (valable 2 min) : il ne rapporte qu'une fois, en ligne comme hors connexion.
  const jetonQr = "qr" in p.identification && !estQrFixe(p.identification.qr) ? sha256(p.identification.qr.trim()) : null;

  const mouvement = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    // Client inscrit ailleurs : sa carte chez ce commerce est créée, avec le bonus de bienvenue.
    const carte = await rejoindreCommerceParId(t, client.id, commerce.id, maintenant);
    // Verrou : les scans d'une même carte passent un par un.
    await tx.execute(sql`SELECT 1 FROM cartes WHERE id = ${carte.id} FOR UPDATE`);
    // Même clé arrivée pendant qu'on attendait le verrou : c'est un rejeu, pas un nouvel achat.
    const rejeu = await tx.query.mouvements.findFirst({ where: eq(s.mouvements.cleUnique, p.cleUnique) });
    if (rejeu) return { ...rejeu, rejeu: true as const };

    // QR déjà utilisé pour un gain non annulé (la carte est verrouillée : pas de course possible).
    if (jetonQr) {
      const [dejaServi] = await tx.select({ id: s.mouvements.id }).from(s.mouvements).where(and(
        eq(s.mouvements.carteId, carte.id), eq(s.mouvements.jetonQr, jetonQr),
        sql`NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = ${s.mouvements.id})`,
      )).limit(1);
      if (dejaServi) throw new ErreurPoints("qr_deja_utilise");
    }

    const [dernier] = await tx.select({ creeLe: s.mouvements.creeLe }).from(s.mouvements)
      .where(and(
        eq(s.mouvements.carteId, carte.id), eq(s.mouvements.type, "gain"),
        // Un gain annulé ne compte pas : le serveur peut refaire tout de suite une saisie erronée.
        sql`NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = ${s.mouvements.id})`,
      ))
      .orderBy(desc(s.mouvements.creeLe)).limit(1);
    if (dernier && maintenant.getTime() - dernier.creeLe.getTime() < regles.delaiEntreGainsMinutes * 60_000) {
      const attendreMin = Math.ceil((regles.delaiEntreGainsMinutes * 60_000 - (maintenant.getTime() - dernier.creeLe.getTime())) / 60_000);
      throw new ErreurPoints("trop_rapproche", { attendreMin });
    }

    // Plafond du jour : gains moins annulations de la journée.
    const [{ total }] = await tx.select({ total: sql<number>`coalesce(sum(${s.mouvements.points}), 0)::int` }).from(s.mouvements)
      .where(and(
        eq(s.mouvements.carteId, carte.id),
        sql`${s.mouvements.type} IN ('gain', 'annulation')`,
        gte(s.mouvements.creeLe, debutJournee(maintenant)),
      ));
    if (total + calcul.points > regles.plafondPointsJour) {
      throw new ErreurPoints("plafond_jour", { restant: Math.max(0, regles.plafondPointsJour - total) });
    }

    const [m] = await tx.insert(s.mouvements).values({
      carteId: carte.id, type: "gain", points: calcul.points, montantDh: p.montantDh.toFixed(2),
      employeId: employe.id, boutiqueId: employe.boutiqueId, cleUnique: p.cleUnique, creeLe: maintenant, jetonQr,
      note: p.scanneLe ? `Hors connexion, scanné le ${p.scanneLe.toISOString()}` : null,
    }).returning();
    return { ...m, rejeu: false as const };
  }).catch(async (e) => {
    // Deux envois simultanés de la même clé : le second renvoie le premier.
    if (/cleUnique|cle_unique/.test(String((e as { cause?: { constraint?: string } }).cause?.constraint ?? ""))) {
      const m = await db.query.mouvements.findFirst({ where: eq(s.mouvements.cleUnique, p.cleUnique) });
      if (m) return { ...m, rejeu: true as const };
    }
    throw e;
  });

  const { rejeu, ...ligne } = mouvement;
  return resultat(db, ligne, rejeu);
}

async function resultat(db: Db, m: typeof s.mouvements.$inferSelect, rejoue: boolean) {
  const carte = (await db.query.cartes.findFirst({ where: eq(s.cartes.id, m.carteId) }))!;
  const client = (await db.query.clients.findFirst({ where: eq(s.clients.id, carte.clientId) }))!;
  const catalogue = await db.select().from(s.recompenses)
    .where(and(eq(s.recompenses.commercantId, carte.commercantId), eq(s.recompenses.actif, true)))
    .orderBy(s.recompenses.prixPoints);
  const prochaine = catalogue.find((r) => r.prixPoints > carte.solde);
  return {
    mouvementId: m.id, points: m.points, solde: carte.solde, rejoue,
    client: { prenom: client.prenom, telephoneFin: client.telephone.slice(-4) },
    disponibles: catalogue.filter((r) => r.prixPoints <= carte.solde).map((r) => r.nom),
    prochaine: prochaine ? { nom: prochaine.nom, manque: prochaine.prixPoints - carte.solde } : null,
  };
}

/** Le patron annule une erreur de la journée ; le registre garde les deux lignes. */
export async function annulerMouvement(
  db: Db,
  p: { employe: Employe; mouvementId: number; cleUnique: string; motif?: string },
  ctx: { maintenant: Date },
) {
  const { employe } = p;
  if (!peut(employe.role, "annulerTransaction")) throw new ErreurPoints("interdit");

  const [ligne] = await db.select({ m: s.mouvements, carte: s.cartes }).from(s.mouvements)
    .innerJoin(s.cartes, eq(s.mouvements.carteId, s.cartes.id))
    .where(eq(s.mouvements.id, p.mouvementId));
  if (!ligne || ligne.carte.commercantId !== employe.commercantId) throw new ErreurPoints("mouvement_introuvable");
  if (ligne.m.type !== "gain") throw new ErreurPoints("annulation_impossible");

  const r = await db.execute<{ meme_jour: boolean }>(
    sql`SELECT ${ligne.m.creeLe.toISOString()}::timestamptz >= ${debutJournee(ctx.maintenant)} AS meme_jour`,
  );
  const memeJour = r.rows[0]?.meme_jour === true;
  if (!memeJour) throw new ErreurPoints("hors_journee");

  try {
    const [annulation] = await db.insert(s.mouvements).values({
      carteId: ligne.m.carteId, type: "annulation", points: -ligne.m.points, annuleMouvementId: ligne.m.id,
      employeId: employe.id, boutiqueId: employe.boutiqueId, cleUnique: p.cleUnique,
      note: p.motif?.slice(0, 200) || null, creeLe: ctx.maintenant,
    }).returning();
    const carte = (await db.query.cartes.findFirst({ where: eq(s.cartes.id, ligne.m.carteId) }))!;
    return { annulationId: annulation.id, solde: carte.solde };
  } catch (e) {
    const c = (e as { cause?: { constraint?: string } }).cause?.constraint ?? "";
    if (c.includes("une_annulation_par_mouvement")) throw new ErreurPoints("deja_annule");
    if (c.includes("solde_non_negatif")) throw new ErreurPoints("solde_insuffisant");
    throw e;
  }
}

/** Les mouvements de la journée du commerce (écran d'annulation du patron, historique du serveur). */
export async function mouvementsDuJour(db: Db, employe: Employe, maintenant: Date) {
  const lignes = await db.select({
    id: s.mouvements.id, type: s.mouvements.type, points: s.mouvements.points, montantDh: s.mouvements.montantDh,
    creeLe: s.mouvements.creeLe, annuleMouvementId: s.mouvements.annuleMouvementId,
    employe: s.employes.nom, employeId: s.mouvements.employeId, prenom: s.clients.prenom, telephone: s.clients.telephone,
  }).from(s.mouvements)
    .innerJoin(s.cartes, eq(s.mouvements.carteId, s.cartes.id))
    .innerJoin(s.clients, eq(s.cartes.clientId, s.clients.id))
    .leftJoin(s.employes, eq(s.mouvements.employeId, s.employes.id))
    .where(and(
      eq(s.cartes.commercantId, employe.commercantId),
      sql`${s.mouvements.type} IN ('gain', 'annulation', 'echange')`,
      gte(s.mouvements.creeLe, debutJournee(maintenant)),
      ...(employe.role === "serveur" ? [eq(s.mouvements.employeId, employe.id)] : []),
    ))
    .orderBy(desc(s.mouvements.creeLe)).limit(100);
  const annules = new Set(lignes.filter((l) => l.annuleMouvementId).map((l) => l.annuleMouvementId));
  return lignes.map(({ telephone, annuleMouvementId, ...l }) => ({
    ...l, telephoneFin: telephone.slice(-4), annule: annules.has(l.id), annuleMouvementId,
  }));
}

/** Code fixe de la carte (créé à la première demande). `renouveler` invalide l'ancien s'il a fuité. */
export async function qrFixeDeLaCarte(db: Db, p: { clientId: string; carteId: string; renouveler?: boolean }) {
  const carte = await db.query.cartes.findFirst({ where: and(eq(s.cartes.id, p.carteId), eq(s.cartes.clientId, p.clientId)) });
  if (!carte) throw new ErreurPoints("mouvement_introuvable");
  if (carte.qrFixe && !p.renouveler) return carte.qrFixe;
  const code = nouveauQrFixe();
  // Deux premières demandes en même temps : la seconde ne doit pas remplacer un code déjà affiché et enregistré.
  const [maj] = await db.update(s.cartes).set({ qrFixe: code })
    .where(and(eq(s.cartes.id, carte.id), p.renouveler ? undefined : isNull(s.cartes.qrFixe))).returning({ id: s.cartes.id });
  if (!maj) return qrFixeDeLaCarte(db, p);
  await db.insert(s.journal).values({ acteur: `client:${p.clientId}`, action: p.renouveler ? "qr_fixe.renouvele" : "qr_fixe.cree", cible: `carte:${carte.id}` });
  return code;
}
