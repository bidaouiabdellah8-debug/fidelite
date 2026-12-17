/**
 * Normalise un numéro marocain au format E.164 (+212XXXXXXXXX).
 * Accepte : 0612345678, 06 12 34 56 78, +212612345678, 00212612345678, 212612345678.
 * Mobiles (06, 07) et fixes (05). Retourne null si le numéro n'est pas valide.
 */
export function normaliserTelephoneMaroc(saisie: string): string | null {
  const chiffres = saisie.replace(/[\s.\-()]/g, "");
  let national: string | null = null;
  if (/^\+212\d{9}$/.test(chiffres)) national = chiffres.slice(4);
  else if (/^00212\d{9}$/.test(chiffres)) national = chiffres.slice(5);
  else if (/^212\d{9}$/.test(chiffres)) national = chiffres.slice(3);
  else if (/^0\d{9}$/.test(chiffres)) national = chiffres.slice(1);
  if (!national || !/^[567]\d{8}$/.test(national)) return null;
  return `+212${national}`;
}
