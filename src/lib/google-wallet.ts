/**
 * Semaine 7 : carte de fidélité Google Wallet (Android).
 *
 * Documentation suivie (décembre 2026) :
 * - lien « Ajouter à Google Wallet » = JWT signé RS256 par le compte de service,
 *   `aud: "google"`, `typ: "savetowallet"`, ouvert sur https://pay.google.com/gp/v/save/<jwt>
 *   https://developers.google.com/wallet/retail/loyalty-cards/use-cases/jwt
 * - notification à l'approche : `merchantLocations`, 10 au plus par classe ;
 *   c'est Google qui choisit la distance et le texte
 * - message avec notification (`TEXT_AND_NOTIFY`) : 3 au plus par carte et par 24 h
 *   https://developers.google.com/wallet/retail/loyalty-cards/use-cases/trigger-push-notifications
 *
 * Aucune dépendance : la signature utilise node:crypto. Sans configuration
 * (GOOGLE_WALLET_ISSUER_ID et GOOGLE_WALLET_COMPTE_SERVICE), la fonction est
 * simplement masquée.
 */
import { createSign } from "node:crypto";
import { COULEURS, COULEUR_PAR_DEFAUT, type Couleur } from "./zellige.ts";

export type ConfigWallet = {
  issuerId: string; email: string; clePrivee: string; urlAppli: string;
  /** Logo de la carte (image publique en https). Par défaut : <APP_URL>/logo-wallet.png. */
  urlLogo?: string;
};

/** Lit la configuration ; `null` si Google Wallet n'est pas (encore) configuré. */
export function configWallet(env: Record<string, string | undefined> = process.env): ConfigWallet | null {
  const issuerId = env.GOOGLE_WALLET_ISSUER_ID?.trim();
  const brut = env.GOOGLE_WALLET_COMPTE_SERVICE?.trim();
  const urlAppli = env.APP_URL?.trim().replace(/\/$/, "");
  if (!issuerId || !brut || !urlAppli) return null;
  // Le fichier JSON du compte de service, tel quel ou encodé en base64 (plus simple dans un .env).
  const json = JSON.parse(brut.startsWith("{") ? brut : Buffer.from(brut, "base64").toString("utf8")) as {
    client_email?: string; private_key?: string;
  };
  if (!json.client_email || !json.private_key) throw new Error("GOOGLE_WALLET_COMPTE_SERVICE : client_email ou private_key manquant");
  return { issuerId, email: json.client_email, clePrivee: json.private_key, urlAppli, urlLogo: env.WALLET_LOGO_URL?.trim() || undefined };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString("base64url");

export function signerJwt(charge: Record<string, unknown>, clePrivee: string): string {
  const entete = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const corps = b64url(JSON.stringify(charge));
  const signature = createSign("RSA-SHA256").update(`${entete}.${corps}`).sign(clePrivee);
  return `${entete}.${corps}.${b64url(signature)}`;
}

// ---------- Contenu de la carte ----------

/** Les identifiants Google n'acceptent que lettres, chiffres, « . », « _ » et « - ». */
export const idClasse = (c: ConfigWallet, commercantId: string) => `${c.issuerId}.commerce-${commercantId}`;
export const idObjet = (c: ConfigWallet, carteId: string) => `${c.issuerId}.carte-${carteId}`;

export type CommerceWallet = {
  id: string; nom: string; positions: { latitude: number; longitude: number }[];
  /** Couleur choisie par le commerce, et chemin de son logo sur notre serveur (sinon : logo Welfa). */
  couleur?: Couleur; cheminLogo?: string | null;
};
export type CarteWallet = {
  id: string; commercantId: string; solde: number; qrFixe: string; prenom: string | null; telephone: string;
  /** Image des carreaux ; absente pour l'essai sans serveur, car Google doit pouvoir la télécharger. */
  zellige?: { couleur: Couleur; colores: number };
  offres: { id: string; titre: string; details: string | null }[];
};

/** Une classe par commerce : nom, logo, couleur et positions des boutiques. */
export function classeFidelite(c: ConfigWallet, commerce: CommerceWallet) {
  return {
    id: idClasse(c, commerce.id),
    issuerName: commerce.nom.slice(0, 40),
    programName: "Carte de fidélité",
    programLogo: {
      sourceUri: { uri: commerce.cheminLogo ? `${c.urlAppli}${commerce.cheminLogo}` : c.urlLogo ?? `${c.urlAppli}/logo-wallet.png` },
      contentDescription: { defaultValue: { language: "fr", value: commerce.nom } },
    },
    hexBackgroundColor: COULEURS[commerce.couleur ?? COULEUR_PAR_DEFAUT].fond,
    reviewStatus: "UNDER_REVIEW",
    countryCode: "MA",
    localizedIssuerName: { defaultValue: { language: "fr", value: commerce.nom.slice(0, 40) } },
    // Google : 10 positions au plus par classe.
    merchantLocations: commerce.positions.slice(0, 10).map((p) => ({ latitude: p.latitude, longitude: p.longitude })),
  };
}

/** Une carte par client et par commerce : solde, code fixe (gain de points seulement) et offres. */
export function objetFidelite(c: ConfigWallet, carte: CarteWallet) {
  return {
    id: idObjet(c, carte.id),
    classId: idClasse(c, carte.commercantId),
    state: "ACTIVE",
    accountId: `••${carte.telephone.slice(-4)}`,
    accountName: carte.prenom?.slice(0, 40) || `••${carte.telephone.slice(-4)}`,
    loyaltyPoints: { label: "Points", balance: { int: carte.solde } },
    // Le code fixe « W1… » : la caisse l'accepte pour gagner des points, jamais pour échanger.
    barcode: { type: "QR_CODE", value: carte.qrFixe, alternateText: "Montrez ce code à la caisse" },
    ...(carte.zellige && {
      heroImage: { sourceUri: { uri: `${c.urlAppli}/api/zellige/${carte.zellige.couleur}/${carte.zellige.colores}` } },
    }),
    linksModuleData: { uris: [{ uri: `${c.urlAppli}/fr/moi`, description: "Mes récompenses", id: "mes-cartes" }] },
    messages: carte.offres.slice(0, 5).map((o) => ({
      id: `offre-${o.id}`, header: o.titre.slice(0, 60), body: (o.details ?? o.titre).slice(0, 280), messageType: "TEXT",
    })),
  };
}

/** Lien « Ajouter à Google Wallet ». La classe est créée par Google si elle n'existe pas encore. */
export function lienAjout(c: ConfigWallet, commerce: CommerceWallet, carte: CarteWallet, maintenant: Date): string {
  // Les offres ne passent pas dans le lien (taille de l'URL) : la synchronisation les ajoute ensuite.
  const objet = { ...objetFidelite(c, { ...carte, offres: [] }), messages: undefined };
  const jwt = signerJwt({
    iss: c.email, aud: "google", typ: "savetowallet", iat: Math.floor(maintenant.getTime() / 1000),
    origins: [c.urlAppli],
    payload: { loyaltyClasses: [classeFidelite(c, commerce)], loyaltyObjects: [objet] },
  }, c.clePrivee);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

// ---------- API REST (synchronisation) ----------

const API = "https://walletobjects.googleapis.com/walletobjects/v1";

export type Requeteur = (url: string, init: RequestInit) => Promise<Response>;

/** Jeton d'accès OAuth 2 du compte de service (flux « JWT bearer »), valable une heure. */
export async function jetonAcces(c: ConfigWallet, maintenant: Date, envoyer: Requeteur = fetch): Promise<string> {
  const iat = Math.floor(maintenant.getTime() / 1000);
  const assertion = signerJwt({
    iss: c.email, scope: "https://www.googleapis.com/auth/wallet_object.issuer",
    aud: "https://oauth2.googleapis.com/token", iat, exp: iat + 3600,
  }, c.clePrivee);
  const r = await envoyer("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
  });
  if (!r.ok) throw new Error(`Google OAuth : ${r.status} ${await r.text()}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

export type ClientWallet = {
  /** Met à jour une classe ou un objet ; `false` si Google ne la connaît pas (carte jamais ajoutée). */
  modifier(type: "loyaltyClass" | "loyaltyObject", id: string, corps: object): Promise<boolean>;
  /** Ajoute un message avec notification sur la carte d'un client. `false` si la limite de 3 par 24 h est atteinte. */
  notifier(idObjet: string, message: { id: string; header: string; body: string }): Promise<boolean>;
};

export function clientWallet(jeton: string, envoyer: Requeteur = fetch): ClientWallet {
  const appel = (url: string, method: string, corps: object) => envoyer(url, {
    method, headers: { authorization: `Bearer ${jeton}`, "content-type": "application/json" }, body: JSON.stringify(corps),
  });
  return {
    async modifier(type, id, corps) {
      const r = await appel(`${API}/${type}/${encodeURIComponent(id)}`, "PATCH", corps);
      if (r.status === 404) return false;
      if (!r.ok) throw new Error(`Google Wallet ${type} ${id} : ${r.status} ${await r.text()}`);
      return true;
    },
    async notifier(id, message) {
      const r = await appel(`${API}/loyaltyObject/${encodeURIComponent(id)}/addMessage`, "POST", {
        message: { ...message, messageType: "TEXT_AND_NOTIFY" },
      });
      if (r.status === 429 || r.status === 404) return false;
      if (!r.ok) {
        const texte = await r.text();
        if (/quota/i.test(texte)) return false;
        throw new Error(`Google Wallet addMessage ${id} : ${r.status} ${texte}`);
      }
      return true;
    },
  };
}
