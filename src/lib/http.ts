import "server-only";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import type { z } from "zod";
import { db } from "@/db";
import { ErreurCompte, lireSession } from "@/services/comptes";
import { ErreurPoints } from "@/services/points";
import { ErreurOffre } from "@/services/offres";
import { ErreurRecompense } from "@/services/recompenses";
import { ErreurAdmin } from "@/services/admin";

export const COOKIE_CLIENT = "fid_client";
export const COOKIE_EMPLOYE = "fid_employe";
export const COOKIE_ADMIN = "fid_admin";

const STATUTS: Record<ErreurCompte["code"], number> = {
  telephone_invalide: 400, pin_invalide: 400, code_incorrect: 400, code_expire: 400,
  pin_incorrect: 401, compte_bloque: 403, commerce_introuvable: 404, employe_introuvable: 404, interdit: 403, pin_deja_utilise: 409,
  trop_tot: 429, trop_de_codes: 429, bloque: 429,
};

/** Lit et valide le corps JSON ; répond 400 si invalide. */
export async function corps<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T> | Response> {
  const json = await req.json().catch(() => null);
  const r = schema.safeParse(json);
  return r.success ? r.data : Response.json({ erreur: "requete_invalide" }, { status: 400 });
}

const STATUTS_POINTS: Record<ErreurPoints["code"], number> = {
  interdit: 403, qr_invalide: 400, qr_expire: 400, telephone_invalide: 400, client_inconnu: 404, compte_bloque: 403,
  montant_invalide: 400, sous_minimum: 400, au_dessus_plafond: 400, trop_rapproche: 429, plafond_jour: 429,
  commerce_inactif: 403, mouvement_introuvable: 404, annulation_impossible: 400, deja_annule: 409,
  hors_journee: 400, solde_insuffisant: 409, qr_deja_utilise: 409, hors_connexion_trop_ancien: 400,
};

export function reponseErreur(e: unknown): Response {
  if (e instanceof ErreurCompte) return Response.json({ erreur: e.code, ...e.details }, { status: STATUTS[e.code] });
  if (e instanceof ErreurRecompense) {
    const statut = {
      interdit: 403, recompense_introuvable: 404, carte_introuvable: 404, solde_insuffisant: 409, rupture: 409,
      qr_invalide: 400, pas_un_qr_echange: 400, echange_introuvable: 404, echange_expire: 410, deja_servi: 409,
      echange_annule: 410, autre_commerce: 403, recompense_invalide: 400,
    }[e.code];
    return Response.json({ erreur: e.code, ...e.details }, { status: statut });
  }
  if (e instanceof ErreurOffre) {
    const statut = { interdit: 403, offre_invalide: 400, trop_d_offres: 409, offre_introuvable: 404, carte_introuvable: 404 }[e.code];
    return Response.json({ erreur: e.code, ...e.details }, { status: statut });
  }
  if (e instanceof ErreurAdmin) {
    const statut = { identifiants_incorrects: 401, bloque: 429, commerce_introuvable: 404, slug_pris: 409, commerce_invalide: 400 }[e.code];
    return Response.json({ erreur: e.code, ...e.details }, { status: statut });
  }
  if (e instanceof ErreurPoints) return Response.json({ erreur: e.code, ...e.details }, { status: STATUTS_POINTS[e.code] });
  console.error(e);
  return Response.json({ erreur: "erreur_serveur" }, { status: 500 });
}

export async function contexteRequete() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || undefined;
  return { ip: ip && /^[\d.:a-fA-F]+$/.test(ip) ? ip : undefined, appareil: h.get("user-agent") ?? undefined };
}

export async function poserCookie(nom: string, jeton: string, expire: Date) {
  (await cookies()).set(nom, jeton, {
    httpOnly: true, sameSite: "lax", path: "/", expires: expire,
    secure: process.env.NODE_ENV === "production",
  });
}

/** Lit l'heure seulement au moment de la requête (exigence de Next.js avec cacheComponents). */
async function lire(nom: string) {
  const jeton = (await cookies()).get(nom)?.value;
  await connection();
  return lireSession(db(), jeton, new Date());
}

export async function sessionClient() {
  const s = await lire(COOKIE_CLIENT);
  return s?.type === "client" ? s : null;
}

export async function sessionEmploye() {
  const s = await lire(COOKIE_EMPLOYE);
  return s?.type === "employe" ? s : null;
}

export async function sessionAdmin() {
  const s = await lire(COOKIE_ADMIN);
  return s?.type === "admin" ? s : null;
}

export const nonConnecte = () => Response.json({ erreur: "non_connecte" }, { status: 401 });
