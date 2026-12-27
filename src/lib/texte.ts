/** Remplace {cle} dans un texte traduit (utilisable côté serveur et navigateur). */
export function t(texte: string, valeurs: Record<string, string | number | undefined | null>): string {
  return texte.replace(/\{(\w+)\}/g, (_, k) => String(valeurs[k] ?? ""));
}

/** Message d'erreur traduit à partir de la réponse JSON de l'API. */
export function messageErreur(erreurs: Record<string, string>, corps: { erreur?: string; [k: string]: unknown } | null): string {
  const code = corps?.erreur ?? "erreur_serveur";
  return t(erreurs[code] ?? erreurs.erreur_serveur, corps as Record<string, string>);
}
