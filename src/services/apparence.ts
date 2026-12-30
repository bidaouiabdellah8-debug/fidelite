/**
 * Apparence de la carte d'un commerce : son logo et sa couleur. Le reste de la
 * carte est commun à tous (voir src/lib/zellige.ts).
 *
 * Le téléphone du patron prépare deux PNG carrés : 660 px pour Google Wallet
 * (taille minimale demandée par Google) et 144 px pour l'application (réseau
 * lent). Le serveur vérifie le format et la taille, et n'accepte rien d'autre :
 * pas de SVG, qui pourrait contenir du code.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import { COULEUR_PAR_DEFAUT, estCouleur, type Couleur } from "@/lib/zellige";
import type { Employe } from "./points";

export const LOGO_PX = 660;
export const VIGNETTE_PX = 144;
const LOGO_MAX = 1_200_000;
const VIGNETTE_MAX = 100_000;

export class ErreurApparence extends Error {
  constructor(public code: "interdit" | "couleur_invalide" | "logo_invalide" | "commerce_introuvable") {
    super(code);
  }
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Vérifie un PNG carré de la taille voulue (signature, en-tête IHDR, bloc de fin). */
export function estPngCarre(b: Buffer, px: number, maxOctets: number): boolean {
  return b.length > 57 && b.length <= maxOctets && b.subarray(0, 8).equals(SIGNATURE)
    && b.toString("latin1", 12, 16) === "IHDR" && b.readUInt32BE(16) === px && b.readUInt32BE(20) === px
    && b.toString("latin1", b.length - 8, b.length - 4) === "IEND";
}

export const cheminLogo = (commercantId: string, version: string) => `/api/logos/${commercantId}?v=${version}`;
export const cheminVignette = (commercantId: string, version: string) => `${cheminLogo(commercantId, version)}&taille=petite`;

/** Ce qu'il faut pour dessiner la carte d'un commerce. */
export function apparenceDuCommerce(c: { id: string; couleur: string; logoVersion: string | null }): { couleur: Couleur; logo: string | null } {
  return {
    couleur: estCouleur(c.couleur) ? c.couleur : COULEUR_PAR_DEFAUT,
    logo: c.logoVersion ? cheminVignette(c.id, c.logoVersion) : null,
  };
}

export async function lireApparence(db: Db, commercantId: string) {
  const c = await db.query.commercants.findFirst({ where: eq(s.commercants.id, commercantId) });
  if (!c) throw new ErreurApparence("commerce_introuvable");
  return { nom: c.nom, ville: c.ville, ...apparenceDuCommerce(c) };
}

/** `logo` absent : le logo ne change pas ; `null` : il est retiré. */
export async function modifierApparence(
  db: Db, p: { employe: Employe; couleur: string; logo?: { image: string; vignette: string } | null }, ctx: { maintenant: Date },
) {
  if (!peut(p.employe.role, "gererApparence")) throw new ErreurApparence("interdit");
  if (!estCouleur(p.couleur)) throw new ErreurApparence("couleur_invalide");
  const commercantId = p.employe.commercantId;
  const valeurs: { couleur: string; logoVersion?: string | null } = { couleur: p.couleur };
  let fichiers: { image: Buffer; vignette: Buffer } | null = null;
  if (p.logo) {
    fichiers = { image: Buffer.from(p.logo.image, "base64"), vignette: Buffer.from(p.logo.vignette, "base64") };
    if (!estPngCarre(fichiers.image, LOGO_PX, LOGO_MAX) || !estPngCarre(fichiers.vignette, VIGNETTE_PX, VIGNETTE_MAX)) {
      throw new ErreurApparence("logo_invalide");
    }
    valeurs.logoVersion = createHash("sha256").update(fichiers.image).update(fichiers.vignette).digest("hex").slice(0, 16);
  } else if (p.logo === null) {
    valeurs.logoVersion = null;
  }
  await db.transaction(async (tx) => {
    const [c] = await tx.update(s.commercants).set(valeurs).where(eq(s.commercants.id, commercantId)).returning({ id: s.commercants.id });
    if (!c) throw new ErreurApparence("commerce_introuvable");
    if (fichiers) {
      const ligne = { ...fichiers, modifieLe: ctx.maintenant };
      await tx.insert(s.logosCommerces).values({ commercantId, ...ligne }).onConflictDoUpdate({ target: s.logosCommerces.commercantId, set: ligne });
    } else if (p.logo === null) {
      await tx.delete(s.logosCommerces).where(eq(s.logosCommerces.commercantId, commercantId));
    }
    await tx.insert(s.journal).values({
      acteur: `employe:${p.employe.id}`, action: "commerce.apparence", cible: `commercant:${commercantId}`, creeLe: ctx.maintenant,
    });
  });
  return lireApparence(db, commercantId);
}

export async function fichierLogo(db: Db, commercantId: string, petite: boolean): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}$/.test(commercantId)) return null;
  const [l] = await db.select({ png: petite ? s.logosCommerces.vignette : s.logosCommerces.image }).from(s.logosCommerces)
    .where(eq(s.logosCommerces.commercantId, commercantId));
  return l?.png ?? null;
}
