/**
 * QR personnel du client (doc d'étude, « Sécurité et anti-fraude ») :
 * il contient l'identifiant du client, l'heure d'émission et une signature
 * HMAC. Il est refusé après 2 minutes : une photo ou une capture d'écran
 * envoyée à un ami ne sert plus à rien (même idée que les bons horodatés de Stamp Me).
 *
 * Format : F1.<clientId sans tirets>.<émis le, secondes>.<signature base64url>
 */
import { createHmac, randomBytes } from "node:crypto";
import { egalConstant } from "./secret";

export const QR_VALIDITE_SEC = 120;
const DECALAGE_HORLOGE_SEC = 30;
const PREFIXE = "F1";

export function secretQr(): string {
  const s = process.env.QR_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("QR_SECRET manquant ou trop court (32 caractères minimum)");
  return "secret-qr-de-developpement-a-ne-pas-utiliser";
}

const signer = (secret: string, corps: string) =>
  createHmac("sha256", secret).update(corps).digest("base64url").slice(0, 22); // 128 bits

export function emettreQrClient(secret: string, clientId: string, maintenant: Date) {
  const emis = Math.floor(maintenant.getTime() / 1000);
  const corps = `${PREFIXE}.${clientId.replaceAll("-", "")}.${emis}`;
  return { contenu: `${corps}.${signer(secret, corps)}`, expireLe: new Date((emis + QR_VALIDITE_SEC) * 1000) };
}

export type LectureQr = { ok: true; clientId: string } | { ok: false; raison: "qr_invalide" | "qr_expire" };

export function lireQrClient(secret: string, contenu: string, maintenant: Date): LectureQr {
  const parts = contenu.trim().split(".");
  if (parts.length !== 4 || parts[0] !== PREFIXE || !/^[0-9a-f]{32}$/.test(parts[1]) || !/^\d{9,11}$/.test(parts[2])) {
    return { ok: false, raison: "qr_invalide" };
  }
  const corps = parts.slice(0, 3).join(".");
  if (!egalConstant(signer(secret, corps), parts[3])) return { ok: false, raison: "qr_invalide" };
  const age = maintenant.getTime() / 1000 - Number(parts[2]);
  if (age > QR_VALIDITE_SEC || age < -DECALAGE_HORLOGE_SEC) return { ok: false, raison: "qr_expire" };
  const h = parts[1];
  return { ok: true, clientId: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` };
}

// ---------- Code fixe (carte Wallet) ----------

const PREFIXE_FIXE = "W1";

/** Nouveau code fixe aléatoire (128 bits). Il identifie une carte, il ne prouve rien d'autre. */
export function nouveauQrFixe(): string {
  return `${PREFIXE_FIXE}.${randomBytes(16).toString("base64url")}`;
}

export const estQrFixe = (contenu: string) => /^W1\.[A-Za-z0-9_-]{22}$/.test(contenu.trim());

// ---------- QR d'échange (usage unique, 5 minutes) ----------

const PREFIXE_ECHANGE = "E1";

/** Le QR d'échange porte l'identifiant de l'échange, signé. L'expiration et l'usage unique sont en base. */
export function qrEchange(secret: string, echangeId: string): string {
  const corps = `${PREFIXE_ECHANGE}.${echangeId.replaceAll("-", "")}`;
  return `${corps}.${signer(secret, corps)}`;
}

export const estQrEchange = (contenu: string) => contenu.trim().startsWith(`${PREFIXE_ECHANGE}.`);

export function lireQrEchange(secret: string, contenu: string): string | null {
  const parts = contenu.trim().split(".");
  if (parts.length !== 3 || parts[0] !== PREFIXE_ECHANGE || !/^[0-9a-f]{32}$/.test(parts[1])) return null;
  if (!egalConstant(signer(secret, `${parts[0]}.${parts[1]}`), parts[2])) return null;
  const h = parts[1];
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
