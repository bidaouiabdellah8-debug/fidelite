import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/** PIN employé : 4 à 6 chiffres. Stocké haché (scrypt + sel), jamais en clair. */
export const PIN_REGEX = /^\d{4,6}$/;

export function hacherPin(pin: string): string {
  if (!PIN_REGEX.test(pin)) throw new Error("Le PIN doit faire 4 à 6 chiffres");
  const sel = randomBytes(16);
  const hash = scryptSync(pin, sel, 32);
  return `scrypt$${sel.toString("base64")}$${hash.toString("base64")}`;
}

export function verifierPin(pin: string, stocke: string): boolean {
  const [algo, selB64, hashB64] = stocke.split("$");
  if (algo !== "scrypt" || !selB64 || !hashB64) return false;
  const attendu = Buffer.from(hashB64, "base64");
  const calcule = scryptSync(pin, Buffer.from(selB64, "base64"), attendu.length);
  return timingSafeEqual(attendu, calcule);
}
