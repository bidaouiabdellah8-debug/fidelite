import { lang } from "next/root-params";
import { notFound } from "next/navigation";
import fr from "./fr.json";

const dictionnaires = {
  fr: () => import("./fr.json").then((m) => m.default),
  ar: () => import("./ar.json").then((m) => m.default),
};

export type Langue = keyof typeof dictionnaires;
export type Dictionnaire = typeof fr;
export const LANGUES = Object.keys(dictionnaires) as Langue[];

export const estLangue = (l: string): l is Langue => l in dictionnaires;
export const direction = (l: Langue) => (l === "ar" ? "rtl" : "ltr");

export async function langueCourante(): Promise<Langue> {
  const l = await lang();
  if (!l || !estLangue(l)) notFound();
  return l;
}

export async function dictionnaire(): Promise<Dictionnaire> {
  return dictionnaires[await langueCourante()]();
}

/** Remplace {cle} dans un texte traduit. */
export function t(texte: string, valeurs: Record<string, string | number>): string {
  return texte.replace(/\{(\w+)\}/g, (_, k) => String(valeurs[k] ?? `{${k}}`));
}
