/**
 * Envoi des codes de vérification. Le fournisseur se choisit avec CODE_FOURNISSEUR.
 * - « console » (défaut hors production) : le code s'affiche dans les logs du serveur.
 * - Un vrai fournisseur SMS ou WhatsApp Business se branchera ici (non choisi à ce jour).
 */
export type Canal = "sms" | "whatsapp";

export interface EnvoyeurCode {
  envoyer(telephone: string, code: string, canal: Canal, langue: "fr" | "ar"): Promise<void>;
}

const MESSAGES = {
  fr: (code: string) => `Votre code Fidélité : ${code}. Il expire dans 10 minutes. Ne le donnez à personne.`,
  ar: (code: string) => `رمز وفاء ديالك: ${code}. صالح لمدة 10 دقائق. ما تعطيه لحتى واحد.`,
};

export const envoyeurConsole: EnvoyeurCode = {
  async envoyer(telephone, code, canal, langue) {
    console.info(`[code ${canal}] ${telephone} → ${MESSAGES[langue](code)}`);
  },
};

export function envoyeurParDefaut(): EnvoyeurCode {
  const fournisseur = process.env.CODE_FOURNISSEUR ?? "console";
  if (fournisseur === "console") {
    if (process.env.NODE_ENV === "production" && process.env.AUTORISER_CODES_CONSOLE !== "1") {
      throw new Error("CODE_FOURNISSEUR=console interdit en production (codes visibles dans les logs)");
    }
    return envoyeurConsole;
  }
  throw new Error(`Fournisseur de codes inconnu : ${fournisseur}`);
}
