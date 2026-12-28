/** Semaine 7 : carte Google Wallet (lien signé, synchronisation, notifications des offres). */
import { afterAll, describe, expect, it } from "vitest";
import { generateKeyPairSync, createVerify, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { type ClientWallet, type ConfigWallet, configWallet, jetonAcces, lienAjout, signerJwt } from "../src/lib/google-wallet";
import { estQrFixe } from "../src/lib/qr";
import { synchroniserWallet, lienGoogleWallet } from "../src/services/wallet";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const clePrivee = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const config: ConfigWallet = { issuerId: "3388000000012345678", email: "wallet@projet.iam.gserviceaccount.com", clePrivee, urlAppli: "https://fidelite.example.ma" };

function lire(jwt: string) {
  const [h, c, sig] = jwt.split(".");
  const ok = createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(sig, "base64url"));
  return { ok, entete: JSON.parse(Buffer.from(h, "base64url").toString()), charge: JSON.parse(Buffer.from(c, "base64url").toString()) };
}

async function commerceEtCarte(p: { accord?: boolean; position?: boolean } = {}) {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Agadir" }).returning();
  await db.insert(s.boutiques).values({ commercantId: c.id, ...(p.position !== false && { latitude: 30.42, longitude: -9.59 }) });
  const [cl] = await db.insert(s.clients).values({ telephone: `+2126${Math.floor(1e7 + Math.random() * 9e7)}`, prenom: "Hiba" }).returning();
  const [carte] = await db.insert(s.cartes).values({ clientId: cl.id, commercantId: c.id, accordOffres: p.accord ?? false }).returning();
  return { c, cl, carte };
}

/** Un faux Google qui enregistre les appels. */
function fauxGoogle(p: { connus?: Set<string>; quota?: boolean } = {}) {
  const appels: { quoi: string; id: string; corps: unknown }[] = [];
  const client: ClientWallet = {
    async modifier(type, id, corps) {
      appels.push({ quoi: type, id, corps });
      return !p.connus || p.connus.has(id);
    },
    async notifier(id, message) {
      appels.push({ quoi: "notifier", id, corps: message });
      return !p.quota;
    },
  };
  return { client, appels };
}

describe("lien « Ajouter à Google Wallet »", () => {
  it("JWT RS256 signé par le compte de service, avec la classe et la carte", () => {
    const url = lienAjout(config,
      { id: "c1", nom: "Café Atlas", positions: [{ latitude: 33.58, longitude: -7.63 }] },
      { id: "k1", commercantId: "c1", solde: 120, qrFixe: "W1.abcdefghijklmnopqrstuv", prenom: "Hiba", telephone: "+212611447788", offres: [{ id: "o1", titre: "Thé offert", details: null }] },
      new Date("2027-01-01T10:00:00Z"));
    expect(url.startsWith("https://pay.google.com/gp/v/save/")).toBe(true);
    const { ok, entete, charge } = lire(url.split("/").at(-1)!);
    expect(ok).toBe(true);
    expect(entete).toEqual({ alg: "RS256", typ: "JWT" });
    expect(charge).toMatchObject({ iss: config.email, aud: "google", typ: "savetowallet", origins: [config.urlAppli], iat: 1798797600 });
    const [classe] = charge.payload.loyaltyClasses;
    const [objet] = charge.payload.loyaltyObjects;
    expect(classe).toMatchObject({ id: `${config.issuerId}.commerce-c1`, issuerName: "Café Atlas", merchantLocations: [{ latitude: 33.58, longitude: -7.63 }] });
    expect(classe.programLogo.sourceUri.uri).toBe("https://fidelite.example.ma/logo-wallet.png");
    expect(objet).toMatchObject({
      id: `${config.issuerId}.carte-k1`, classId: classe.id, state: "ACTIVE", accountId: "••7788",
      loyaltyPoints: { balance: { int: 120 } }, barcode: { type: "QR_CODE", value: "W1.abcdefghijklmnopqrstuv" },
    });
    expect(objet.messages).toBeUndefined(); // les offres arrivent par la synchronisation
    expect(objet.accountName).toBe("Hiba");
    expect(url.length).toBeLessThan(2500);
  });

  it("10 positions au plus par classe (limite Google)", () => {
    const positions = Array.from({ length: 12 }, (_, i) => ({ latitude: 33 + i / 100, longitude: -7 }));
    const url = lienAjout(config, { id: "c", nom: "Chaîne", positions }, { id: "k", commercantId: "c", solde: 0, qrFixe: "W1.x", prenom: null, telephone: "+212600000000", offres: [] }, new Date());
    expect(lire(url.split("/").at(-1)!).charge.payload.loyaltyClasses[0].merchantLocations).toHaveLength(10);
  });

  it("lit la configuration (JSON brut ou base64), sinon la fonction reste masquée", () => {
    const json = JSON.stringify({ client_email: config.email, private_key: clePrivee });
    expect(configWallet({ GOOGLE_WALLET_ISSUER_ID: "1", GOOGLE_WALLET_COMPTE_SERVICE: json, APP_URL: "https://a.ma/" })).toMatchObject({ issuerId: "1", email: config.email, urlAppli: "https://a.ma" });
    expect(configWallet({ GOOGLE_WALLET_ISSUER_ID: "1", GOOGLE_WALLET_COMPTE_SERVICE: Buffer.from(json).toString("base64"), APP_URL: "https://a.ma" })?.email).toBe(config.email);
    expect(configWallet({ GOOGLE_WALLET_ISSUER_ID: "1", APP_URL: "https://a.ma" })).toBeNull();
    expect(configWallet({})).toBeNull();
  });

  it("le client obtient le lien pour sa carte seulement ; le code fixe est créé", async () => {
    const { cl, carte } = await commerceEtCarte();
    const url = await lienGoogleWallet(db, config, { clientId: cl.id, carteId: carte.id }, { maintenant: new Date() });
    const objet = lire(url.split("/").at(-1)!).charge.payload.loyaltyObjects[0];
    const apres = await db.query.cartes.findFirst({ where: eq(s.cartes.id, carte.id) });
    expect(estQrFixe(objet.barcode.value)).toBe(true);
    expect(objet.barcode.value).toBe(apres?.qrFixe);
    expect(apres?.walletDemandeeLe).toBeInstanceOf(Date);

    const autre = await commerceEtCarte();
    await expect(lienGoogleWallet(db, config, { clientId: autre.cl.id, carteId: carte.id }, { maintenant: new Date() })).rejects.toMatchObject({ code: "mouvement_introuvable" });
  });
});

describe("synchronisation avec Google", () => {
  it("n'envoie que ce qui a changé ; une carte pas encore ajoutée est ignorée", async () => {
    const { cl, carte } = await commerceEtCarte();
    await lienGoogleWallet(db, config, { clientId: cl.id, carteId: carte.id }, { maintenant: new Date() });
    const idCarte = `${config.issuerId}.carte-${carte.id}`;

    const absent = fauxGoogle({ connus: new Set() });
    const b0 = await synchroniserWallet(db, config, absent.client, { maintenant: new Date() });
    expect(b0.absentes).toBeGreaterThanOrEqual(1);

    const g = fauxGoogle();
    await synchroniserWallet(db, config, g.client, { maintenant: new Date() });
    const envoi = g.appels.find((a) => a.id === idCarte);
    expect(envoi?.corps).toMatchObject({ loyaltyPoints: { balance: { int: 0 } }, state: "ACTIVE" });
    expect(envoi?.corps).not.toHaveProperty("id");
    expect(g.appels.find((a) => a.id === `${config.issuerId}.commerce-${carte.commercantId}`)?.corps).not.toHaveProperty("reviewStatus");

    const g2 = fauxGoogle();
    await synchroniserWallet(db, config, g2.client, { maintenant: new Date() });
    expect(g2.appels.some((a) => a.id === idCarte)).toBe(false);

    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 35, cleUnique: randomUUID() });
    const g3 = fauxGoogle();
    await synchroniserWallet(db, config, g3.client, { maintenant: new Date() });
    expect(g3.appels.find((a) => a.id === idCarte)?.corps).toMatchObject({ loyaltyPoints: { balance: { int: 35 } } });
  });

  it("nouvelle offre : une notification par carte qui accepte, avant la mise à jour de la carte, jamais deux fois", async () => {
    const oui = await commerceEtCarte({ accord: true });
    const [cl2] = await db.insert(s.clients).values({ telephone: `+2126${Math.floor(1e7 + Math.random() * 9e7)}` }).returning();
    const [non] = await db.insert(s.cartes).values({ clientId: cl2.id, commercantId: oui.c.id, accordOffres: false }).returning();
    const maintenant = new Date();
    await lienGoogleWallet(db, config, { clientId: oui.cl.id, carteId: oui.carte.id }, { maintenant });
    await lienGoogleWallet(db, config, { clientId: cl2.id, carteId: non.id }, { maintenant });
    const [offre] = await db.insert(s.offres).values({
      commercantId: oui.c.id, titre: "Thé offert", details: "De 15 h à 18 h", debutLe: new Date(maintenant.getTime() - 60_000), finLe: new Date(maintenant.getTime() + 86_400_000),
    }).returning();
    const idOui = `${config.issuerId}.carte-${oui.carte.id}`;

    const plein = fauxGoogle({ quota: true });
    await synchroniserWallet(db, config, plein.client, { maintenant });
    expect(await db.select().from(s.walletNotifications).where(eq(s.walletNotifications.offreId, offre.id))).toHaveLength(0);

    const g = fauxGoogle();
    const bilan = await synchroniserWallet(db, config, g.client, { maintenant });
    const notifs = g.appels.filter((a) => a.quoi === "notifier");
    expect(notifs.map((a) => a.id)).toEqual([idOui]);
    expect(notifs[0].corps).toEqual({ id: `offre-${offre.id}`, header: "Thé offert", body: "De 15 h à 18 h" });
    expect(bilan.notifications).toBe(1);
    // Premier passage (quota plein) : notification tentée avant la mise à jour de la carte,
    // la carte qui accepte porte l'offre, l'autre non.
    const p = plein.appels;
    expect(p.findIndex((a) => a.quoi === "notifier")).toBeLessThan(p.findIndex((a) => a.id === idOui && a.quoi === "loyaltyObject"));
    expect(p.find((a) => a.id === idOui && a.quoi === "loyaltyObject")?.corps).toMatchObject({ messages: [{ id: `offre-${offre.id}`, messageType: "TEXT" }] });
    expect(p.find((a) => a.id === `${config.issuerId}.carte-${non.id}`)?.corps).toMatchObject({ messages: [] });

    const g2 = fauxGoogle();
    await synchroniserWallet(db, config, g2.client, { maintenant });
    expect(g2.appels.filter((a) => a.quoi === "notifier")).toHaveLength(0);
  });
});

describe("API Google", () => {
  it("jeton d'accès : assertion signée avec le bon périmètre", async () => {
    let recu = "";
    const jeton = await jetonAcces(config, new Date("2027-01-01T00:00:00Z"), async (url, init) => {
      expect(url).toBe("https://oauth2.googleapis.com/token");
      recu = String(init.body);
      return Response.json({ access_token: "ya29.test" });
    });
    expect(jeton).toBe("ya29.test");
    const assertion = new URLSearchParams(recu).get("assertion")!;
    const { ok, charge } = lire(assertion);
    expect(ok).toBe(true);
    expect(charge).toMatchObject({ iss: config.email, scope: "https://www.googleapis.com/auth/wallet_object.issuer", aud: "https://oauth2.googleapis.com/token" });
    expect(charge.exp - charge.iat).toBe(3600);
  });

  it("signerJwt produit trois parties base64url", () => {
    expect(signerJwt({ a: 1 }, clePrivee).split(".")).toHaveLength(3);
  });
});
