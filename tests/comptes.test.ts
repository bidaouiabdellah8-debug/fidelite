import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import type { Canal, EnvoyeurCode } from "../src/lib/envoi-code";
import { peut } from "../src/lib/droits";
import {
  ErreurCompte, LIMITES, ajouterServeur, listerEquipe, retirerServeur, connecterEmploye, creerEmploye, demanderCode, lireSession,
  revoquerSession, revoquerSessionsEmployes, verifierCode,
} from "../src/services/comptes";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secret = "secret-de-test-secret-de-test-0123456789";
let envoyes: { telephone: string; code: string; canal: Canal }[] = [];
const envoyeur: EnvoyeurCode = { envoyer: async (telephone, code, canal) => { envoyes.push({ telephone, code, canal }); } };
beforeEach(() => { envoyes = []; });

let horloge = new Date("2027-01-10T09:00:00Z");
const avancer = (minutes: number) => (horloge = new Date(horloge.getTime() + minutes * 60_000));
const ctx = () => ({ maintenant: horloge, secret, envoyeur });

let n = 0;
/** Numéro unique par test : 06 + 8 chiffres. */
const nouveauNumero = () => `06${String(Date.now() % 1e6).padStart(6, "0")}${String(n++ % 100).padStart(2, "0")}`;

async function commerce(bonus = 20) {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Fès" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: bonus });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  return { c, b };
}

async function erreur(p: Promise<unknown>) {
  try { await p; } catch (e) { if (e instanceof ErreurCompte) return e; throw e; }
  throw new Error("aurait dû échouer");
}

describe("inscription du client par code", () => {
  it("parcours complet : code envoyé, vérifié, client + carte + bonus de bienvenue + session", async () => {
    const { c } = await commerce(20);
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0].code).toMatch(/^\d{6}$/);

    const r = await verifierCode(db, { telephone: tel, code: envoyes[0].code, prenom: "Salma", accordMarketing: true, commerceSlug: c.slug }, ctx());
    expect(r.nouveauClient).toBe(true);
    expect(r.carte?.bonus).toBe(20);
    const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.id, r.carte!.id));
    expect(carte.solde).toBe(20);
    const client = await db.query.clients.findFirst({ where: eq(s.clients.id, r.clientId) });
    expect(client?.accordMarketing).toBe(true);
    expect(client?.accordMarketingLe).not.toBeNull();

    const session = await lireSession(db, r.jeton, horloge);
    expect(session?.type).toBe("client");
  });

  it("le code n'est pas stocké en clair", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    const lignes = await db.select().from(s.codesVerification);
    expect(lignes.some((l) => l.codeHash.includes(envoyes[0].code) && l.codeHash.length < 10)).toBe(false);
  });

  it("sans case cochée, pas d'accord marketing (loi 09-08)", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    const r = await verifierCode(db, { telephone: tel, code: envoyes[0].code }, ctx());
    const client = await db.query.clients.findFirst({ where: eq(s.clients.id, r.clientId) });
    expect(client?.accordMarketing).toBe(false);
    expect(client?.accordMarketingLe).toBeNull();
  });

  it("le bonus de bienvenue n'est donné qu'une fois par commerce", async () => {
    const { c } = await commerce(20);
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    const r1 = await verifierCode(db, { telephone: tel, code: envoyes[0].code, commerceSlug: c.slug }, ctx());
    avancer(2);
    await demanderCode(db, { telephone: tel }, ctx());
    const r2 = await verifierCode(db, { telephone: tel, code: envoyes[1].code, commerceSlug: c.slug }, ctx());
    expect(r2.nouveauClient).toBe(false);
    expect(r2.carte?.id).toBe(r1.carte?.id);
    expect(r2.carte?.bonus).toBe(0);
    const [carte] = await db.select().from(s.cartes).where(eq(s.cartes.id, r1.carte!.id));
    expect(carte.solde).toBe(20);
  });

  it("un code ne sert qu'une fois", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    await verifierCode(db, { telephone: tel, code: envoyes[0].code }, ctx());
    expect((await erreur(verifierCode(db, { telephone: tel, code: envoyes[0].code }, ctx()))).code).toBe("code_expire");
  });

  it("un code expire après 10 minutes", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    avancer(LIMITES.codeValiditeMin + 1);
    expect((await erreur(verifierCode(db, { telephone: tel, code: envoyes[0].code }, ctx()))).code).toBe("code_expire");
  });

  it("5 mauvais codes bloquent le numéro 15 minutes, même avec le bon code", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    const bon = envoyes[0].code;
    const faux = bon === "000000" ? "111111" : "000000";
    for (let i = 1; i < LIMITES.essaisParCode; i++) {
      const e = await erreur(verifierCode(db, { telephone: tel, code: faux }, ctx()));
      expect(e.code).toBe("code_incorrect");
      expect(e.details.essaisRestants).toBe(LIMITES.essaisParCode - i);
    }
    expect((await erreur(verifierCode(db, { telephone: tel, code: faux }, ctx()))).code).toBe("bloque");
    expect((await erreur(verifierCode(db, { telephone: tel, code: bon }, ctx()))).code).toBe("bloque");
    expect((await erreur(demanderCode(db, { telephone: tel }, ctx()))).code).toBe("bloque");
    avancer(LIMITES.blocageMin + 1);
    await demanderCode(db, { telephone: tel }, ctx());
    await verifierCode(db, { telephone: tel, code: envoyes[1].code }, ctx());
  });

  it("limite l'envoi : 1 code par minute et 5 par heure (coût des SMS)", async () => {
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    expect((await erreur(demanderCode(db, { telephone: tel }, ctx()))).code).toBe("trop_tot");
    for (let i = 1; i < LIMITES.codesParHeure; i++) { avancer(2); await demanderCode(db, { telephone: tel }, ctx()); }
    avancer(2);
    expect((await erreur(demanderCode(db, { telephone: tel }, ctx()))).code).toBe("trop_de_codes");
    avancer(61);
    await demanderCode(db, { telephone: tel }, ctx());
  });

  it("refuse un numéro invalide et un client bloqué", async () => {
    expect((await erreur(demanderCode(db, { telephone: "12345" }, ctx()))).code).toBe("telephone_invalide");
    const tel = nouveauNumero();
    await db.insert(s.clients).values({ telephone: `+212${tel.slice(1)}`, bloque: true });
    expect((await erreur(demanderCode(db, { telephone: tel }, ctx()))).code).toBe("compte_bloque");
  });
});

describe("connexion des employés par PIN", () => {
  it("le patron et le serveur se connectent avec leur PIN et ont leur rôle", async () => {
    const { c, b } = await commerce();
    await creerEmploye(db, { boutiqueId: b.id, nom: "Youssef", pin: "1234", role: "patron" });
    await creerEmploye(db, { boutiqueId: b.id, nom: "Karim", pin: "5678", role: "serveur" });
    const p = await connecterEmploye(db, { commerceSlug: c.slug, pin: "1234" }, { maintenant: horloge });
    const sv = await connecterEmploye(db, { commerceSlug: c.slug, pin: "5678" }, { maintenant: horloge });
    expect(p.employe.role).toBe("patron");
    expect(sv.employe.role).toBe("serveur");
    const session = await lireSession(db, sv.jeton, horloge);
    expect(session?.type === "employe" && session.employe.commercantId).toBe(c.id);
  });

  it("deux employés d'un même commerce ne peuvent pas avoir le même PIN", async () => {
    const { b } = await commerce();
    await creerEmploye(db, { boutiqueId: b.id, nom: "A", pin: "2468", role: "serveur" });
    expect((await erreur(creerEmploye(db, { boutiqueId: b.id, nom: "B", pin: "2468", role: "serveur" }))).code).toBe("pin_deja_utilise");
  });

  it("le patron ajoute et retire un serveur ; un serveur ou un autre patron ne peut pas", async () => {
    const { c, b } = await commerce();
    const gerant = async (x: { c: { id: string }; b: { id: string } }, pin: string) => {
      const e = await creerEmploye(db, { boutiqueId: x.b.id, nom: "Patron", pin, role: "patron" });
      return { id: e.id, role: e.role, boutiqueId: x.b.id, commercantId: x.c.id };
    };
    const patron = await gerant({ c, b }, "1234");
    const sv = await ajouterServeur(db, { patron, nom: " Karim ", pin: "5678" });
    expect(await listerEquipe(db, patron)).toMatchObject([{ role: "patron" }, { nom: "Karim", role: "serveur" }]);
    expect((await erreur(ajouterServeur(db, { patron, nom: "Ali", pin: "5678" }))).code).toBe("pin_deja_utilise");
    expect((await erreur(ajouterServeur(db, { patron: { ...patron, role: "serveur" }, nom: "Ali", pin: "4444" }))).code).toBe("interdit");
    const autre = await gerant(await commerce(), "1234");
    expect((await erreur(retirerServeur(db, { patron: autre, employeId: sv.id }, { maintenant: horloge }))).code).toBe("employe_introuvable");
    expect((await erreur(retirerServeur(db, { patron, employeId: patron.id }, { maintenant: horloge }))).code).toBe("employe_introuvable");
    const { jeton } = await connecterEmploye(db, { commerceSlug: c.slug, pin: "5678" }, { maintenant: horloge });
    await retirerServeur(db, { patron, employeId: sv.id }, { maintenant: horloge });
    expect(await lireSession(db, jeton, horloge)).toBeNull();
    expect((await erreur(connecterEmploye(db, { commerceSlug: c.slug, pin: "5678" }, { maintenant: horloge }))).code).toBe("pin_incorrect");
  });

  it("le PIN d'un autre commerce ne marche pas", async () => {
    const a = await commerce();
    const autre = await commerce();
    await creerEmploye(db, { boutiqueId: a.b.id, nom: "A", pin: "1357", role: "patron" });
    expect((await erreur(connecterEmploye(db, { commerceSlug: autre.c.slug, pin: "1357" }, { maintenant: horloge }))).code).toBe("pin_incorrect");
  });

  it("5 PIN faux bloquent le commerce 15 minutes", async () => {
    const { c, b } = await commerce();
    await creerEmploye(db, { boutiqueId: b.id, nom: "A", pin: "9999", role: "patron" });
    for (let i = 0; i < LIMITES.echecsPinMax; i++) {
      expect((await erreur(connecterEmploye(db, { commerceSlug: c.slug, pin: "0000" }, { maintenant: horloge }))).code).toBe("pin_incorrect");
    }
    expect((await erreur(connecterEmploye(db, { commerceSlug: c.slug, pin: "9999" }, { maintenant: horloge }))).code).toBe("bloque");
    avancer(LIMITES.blocageMin + 1);
    await connecterEmploye(db, { commerceSlug: c.slug, pin: "9999" }, { maintenant: horloge });
  });

  it("un employé désactivé ou un commerce suspendu perd l'accès immédiatement", async () => {
    const { c, b } = await commerce();
    const e = await creerEmploye(db, { boutiqueId: b.id, nom: "A", pin: "4321", role: "serveur" });
    const { jeton } = await connecterEmploye(db, { commerceSlug: c.slug, pin: "4321" }, { maintenant: horloge });
    await db.update(s.employes).set({ actif: false }).where(eq(s.employes.id, e.id));
    expect(await lireSession(db, jeton, horloge)).toBeNull();
    await db.update(s.employes).set({ actif: true }).where(eq(s.employes.id, e.id));
    await db.update(s.commercants).set({ statut: "suspendu" }).where(eq(s.commercants.id, c.id));
    expect(await lireSession(db, jeton, horloge)).toBeNull();
  });
});

describe("sessions et rôles", () => {
  it("déconnexion et déconnexion à distance (téléphone volé)", async () => {
    const { c, b } = await commerce();
    const e = await creerEmploye(db, { boutiqueId: b.id, nom: "A", pin: "8642", role: "serveur" });
    const s1 = await connecterEmploye(db, { commerceSlug: c.slug, pin: "8642" }, { maintenant: horloge });
    const s2 = await connecterEmploye(db, { commerceSlug: c.slug, pin: "8642" }, { maintenant: horloge });
    await revoquerSession(db, s1.jeton, horloge);
    expect(await lireSession(db, s1.jeton, horloge)).toBeNull();
    expect(await lireSession(db, s2.jeton, horloge)).not.toBeNull();
    expect(await revoquerSessionsEmployes(db, [e.id], horloge)).toBe(1);
    expect(await lireSession(db, s2.jeton, horloge)).toBeNull();
  });

  it("une session employé expire après la journée de travail", async () => {
    const { c, b } = await commerce();
    await creerEmploye(db, { boutiqueId: b.id, nom: "A", pin: "7531", role: "serveur" });
    const { jeton } = await connecterEmploye(db, { commerceSlug: c.slug, pin: "7531" }, { maintenant: horloge });
    expect(await lireSession(db, jeton, new Date(horloge.getTime() + (LIMITES.sessionEmployeHeures + 1) * 3600_000))).toBeNull();
  });

  it("jeton inconnu = pas de session", async () => {
    expect(await lireSession(db, "nimporte-quoi", horloge)).toBeNull();
    expect(await lireSession(db, undefined, horloge)).toBeNull();
  });

  it("droits : le serveur scanne et sert, le patron fait tout (tableau du doc)", () => {
    expect(peut("serveur", "donnerPoints")).toBe(true);
    expect(peut("serveur", "validerEchange")).toBe(true);
    for (const a of ["annulerTransaction", "gererRecompenses", "reglerPoints", "voirStatistiques", "gererEmployes", "envoyerMessages", "gererAbonnement"] as const) {
      expect(peut("serveur", a)).toBe(false);
      expect(peut("patron", a)).toBe(true);
    }
  });
});

describe("mes cartes", () => {
  it("donne le solde, ce qui est disponible et ce qu'il manque pour la prochaine récompense", async () => {
    const { cartesDuClient } = await import("../src/services/cartes");
    const { c } = await commerce(20);
    await db.insert(s.recompenses).values([
      { commercantId: c.id, nom: "Café offert", prixPoints: 120 },
      { commercantId: c.id, nom: "Thé offert", prixPoints: 15 },
      { commercantId: c.id, nom: "Inactif", prixPoints: 10, actif: false },
    ]);
    const tel = nouveauNumero();
    await demanderCode(db, { telephone: tel }, ctx());
    const r = await verifierCode(db, { telephone: tel, code: envoyes[0].code, commerceSlug: c.slug }, ctx());
    const [carte] = await cartesDuClient(db, r.clientId);
    expect(carte.solde).toBe(20);
    expect(carte.disponibles.map((x) => x.nom)).toEqual(["Thé offert"]);
    expect(carte.prochaine).toMatchObject({ nom: "Café offert", manque: 100 });
  });
});
