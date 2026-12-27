import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Secret serveur pour hacher les codes de vérification. Obligatoire en production. */
export function secretAuth(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET manquant ou trop court (32 caractères minimum)");
  return "secret-de-developpement-a-ne-pas-utiliser-en-production";
}

export const hmac = (secret: string, valeur: string) => createHmac("sha256", secret).update(valeur).digest("hex");
export const sha256 = (valeur: string) => createHash("sha256").update(valeur).digest("hex");
export const jetonAleatoire = () => randomBytes(32).toString("base64url");

export function egalConstant(a: string, b: string): boolean {
  const ba = Buffer.from(a), bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
