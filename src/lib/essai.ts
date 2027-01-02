/**
 * Mode essai : découvrir Welfa avec de faux clients, sans SMS ni caméra.
 * Il affiche les codes de connexion à l'écran : n'importe qui pourrait donc
 * entrer dans n'importe quel compte. À n'activer que sur une base de faux clients.
 * Il reste éteint dès qu'un vrai fournisseur de codes est configuré.
 */
export const modeEssai = (env: Record<string, string | undefined> = process.env) =>
  env.MODE_ESSAI === "1" && (env.CODE_FOURNISSEUR ?? "console") === "console";

/** Remplace la caméra : l'écran du client envoie son QR à la caisse ouverte dans le même navigateur. */
const CANAL = "welfa-essai-scan";

export function montrerALaCaisse(contenu: string) {
  const canal = new BroadcastChannel(CANAL);
  canal.postMessage(contenu);
  canal.close();
}

export function ecouterClient(onLu: (contenu: string) => void) {
  const canal = new BroadcastChannel(CANAL);
  canal.onmessage = (e) => { if (typeof e.data === "string") onLu(e.data); };
  return () => canal.close();
}

/** Faux clients mis en avant sur la page d'essai (créés par scripts/essai.mts). */
export const CLIENTS_ESSAI = [
  { prenom: "Omar", telephone: "0600000002", situation: "110 points : il lui manque 10 points pour un café offert" },
  { prenom: "Amine", telephone: "0600000003", situation: "135 points : il peut déjà prendre un café offert" },
  { prenom: "Khadija", telephone: "0600000004", situation: "320 points : elle peut choisir toutes les récompenses" },
  { prenom: "Nadia", telephone: "0600000005", situation: "une carte au café et une autre à la boulangerie" },
  { prenom: "Salma", telephone: "0600000001", situation: "56 points : une nouvelle cliente" },
] as const;

export const EMPLOYES_ESSAI = [
  { nom: "Karim, serveur au Café Atlas", slug: "cafe-atlas", pin: "5678" },
  { nom: "Youssef, patron du Café Atlas", slug: "cafe-atlas", pin: "1234" },
  { nom: "Samira, patronne de la Boulangerie Nour", slug: "boulangerie-nour", pin: "1234" },
] as const;
