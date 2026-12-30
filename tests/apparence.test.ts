import { randomUUID } from "node:crypto";
import { deflateSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { classeFidelite, objetFidelite, type ConfigWallet } from "../src/lib/google-wallet";
import { COULEURS, carreaux, carreauxColores, initiales } from "../src/lib/zellige";
import { LOGO_PX, VIGNETTE_PX, estPngCarre, fichierLogo, lireApparence, modifierApparence } from "../src/services/apparence";
import { cartesDuClient } from "../src/services/cartes";
import type { Employe } from "../src/services/points";
import { commerceWallet } from "../src/services/wallet";
import { db, nouvelleCarte, pool } from "./outils";

afterAll(() => pool.end());

/** PNG gris minimal. Les sommes de contrôle ne servent pas ici : le serveur vérifie la structure. */
function png(l: number, h = l) {
  const bloc = (type: string, d: Buffer) => {
    const taille = Buffer.alloc(4); taille.writeUInt32BE(d.length);
    return Buffer.concat([taille, Buffer.from(type, "latin1"), d, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(l, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloc("IHDR", ihdr), bloc("IDAT", deflateSync(Buffer.alloc((l + 1) * h))), bloc("IEND", Buffer.alloc(0)),
  ]);
}
const logo = () => ({ image: png(LOGO_PX).toString("base64"), vignette: png(VIGNETTE_PX).toString("base64") });
const ctx = () => ({ maintenant: new Date() });

async function commerce() {
  const base = await nouvelleCarte();
  const [b] = await db.insert(s.boutiques).values({ commercantId: base.commercant.id }).returning();
  const [p, sv] = await db.insert(s.employes).values([
    { boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" },
    { boutiqueId: b.id, nom: "Serveur", role: "serveur", pinHash: "x" },
  ]).returning();
  const emp = (e: typeof p): Employe => ({ id: e.id, role: e.role, boutiqueId: b.id, commercantId: base.commercant.id });
  return { ...base, patron: emp(p), serveur: emp(sv) };
}

describe("carreaux de la carte Zellige", () => {
  it("suivent le solde ; le dernier attend la récompense", () => {
    const cafe = { prixPoints: 120 };
    expect([0, 9, 10, 86, 119].map((n) => carreauxColores(n, cafe, 0))).toEqual([0, 0, 1, 8, 11]);
    expect(carreauxColores(300, null, 3)).toBe(12); // tout est accessible
    expect(carreauxColores(50, null, 0)).toBe(0); // pas de catalogue
  });

  it("se remplissent de droite à gauche en arabe", () => {
    expect(carreaux(1, "#fff", 6)[0].x).toBe(26);
    expect(carreaux(1, "#fff", 6, true)[0].x).toBe(286);
    expect(carreaux(8, "#fff", 6).filter((c) => c.plein)).toHaveLength(8);
  });

  it("texte blanc lisible sur chaque couleur (contraste ≥ 4,5)", () => {
    for (const { fond } of Object.values(COULEURS)) {
      const [r, v, b] = [1, 3, 5].map((i) => parseInt(fond.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      expect(1.05 / (0.2126 * r + 0.7152 * v + 0.0722 * b + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("initiales quand il n'y a pas de logo", () => {
    expect([initiales("Café Atlas"), initiales("  zitoun "), initiales("مقهى الأطلس")]).toEqual(["CA", "Z", "ما"]);
  });
});

describe("logo et couleur d'un commerce", () => {
  it("le patron les enregistre ; la carte du client les montre ; il peut retirer le logo", async () => {
    const { patron, client, commercant } = await commerce();
    const a = await modifierApparence(db, { employe: patron, couleur: "prune", logo: logo() }, ctx());
    expect(a).toMatchObject({ couleur: "prune", logo: expect.stringMatching(new RegExp(`^/api/logos/${commercant.id}\\?v=[0-9a-f]{16}&taille=petite$`)) });
    expect((await cartesDuClient(db, client.id))[0].commerce).toMatchObject({ couleur: "prune", logo: a.logo });
    expect((await fichierLogo(db, commercant.id, false))?.equals(png(LOGO_PX))).toBe(true);
    expect((await fichierLogo(db, commercant.id, true))?.equals(png(VIGNETTE_PX))).toBe(true);

    // Changer seulement la couleur garde le logo.
    expect(await modifierApparence(db, { employe: patron, couleur: "nuit" }, ctx())).toMatchObject({ couleur: "nuit", logo: a.logo });
    expect((await modifierApparence(db, { employe: patron, couleur: "nuit", logo: null }, ctx())).logo).toBeNull();
    expect(await fichierLogo(db, commercant.id, false)).toBeNull();
    const traces = await db.select().from(s.journal).where(eq(s.journal.cible, `commercant:${commercant.id}`));
    expect(traces.filter((x) => x.action === "commerce.apparence")).toHaveLength(3);
  });

  it("refuse le serveur, une couleur inconnue et tout ce qui n'est pas un PNG à la bonne taille", async () => {
    const { patron, serveur, commercant } = await commerce();
    await expect(modifierApparence(db, { employe: serveur, couleur: "nuit" }, ctx())).rejects.toMatchObject({ code: "interdit" });
    await expect(modifierApparence(db, { employe: patron, couleur: "toString" }, ctx())).rejects.toMatchObject({ code: "couleur_invalide" });
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>".padEnd(200)).toString("base64");
    for (const image of [svg, png(300).toString("base64"), png(LOGO_PX, 300).toString("base64"), ""]) {
      await expect(modifierApparence(db, { employe: patron, couleur: "nuit", logo: { ...logo(), image } }, ctx())).rejects.toMatchObject({ code: "logo_invalide" });
    }
    expect(estPngCarre(png(LOGO_PX), LOGO_PX, 100)).toBe(false); // trop lourd
    expect(await lireApparence(db, commercant.id)).toMatchObject({ couleur: "emeraude", logo: null }); // rien n'a changé
    expect(await fichierLogo(db, "../../etc/passwd", false)).toBeNull();
    expect(await fichierLogo(db, randomUUID(), false)).toBeNull();
  });

  it("Google Wallet : logo et couleur du commerce, image des carreaux selon le solde", async () => {
    const { patron, commercant } = await commerce();
    const config: ConfigWallet = { issuerId: "1", email: "a@b.c", clePrivee: "", urlAppli: "https://welfa.example", urlLogo: "https://logo.example/welfa.png" };
    const avant = classeFidelite(config, await commerceWallet(db, commercant.id));
    expect(avant.programLogo.sourceUri.uri).toBe("https://logo.example/welfa.png");
    await modifierApparence(db, { employe: patron, couleur: "terre", logo: logo() }, ctx());
    const apres = classeFidelite(config, await commerceWallet(db, commercant.id));
    expect(apres.hexBackgroundColor).toBe("#9a3412");
    expect(apres.programLogo.sourceUri.uri).toMatch(new RegExp(`^https://welfa.example/api/logos/${commercant.id}\\?v=[0-9a-f]{16}$`));

    const carte = { id: "k", commercantId: commercant.id, solde: 86, qrFixe: "W1.x", prenom: null, telephone: "+212600000000", offres: [] };
    expect(objetFidelite(config, { ...carte, zellige: { couleur: "terre", colores: 8 } })).toMatchObject({ heroImage: { sourceUri: { uri: "https://welfa.example/api/zellige/terre/8" } } });
    expect(objetFidelite(config, carte)).not.toHaveProperty("heroImage");
  });
});
