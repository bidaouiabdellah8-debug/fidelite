/** Semaine 8 : caisse hors connexion (serveur et file d'attente du téléphone). */
import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { type Envoyeur, FILE_MAX, envoyerFile, garder, operationsEnAttente, operationsRefusees } from "../src/lib/file-hors-connexion";
import { emettreQrClient } from "../src/lib/qr";
import { HORS_CONNEXION_MAX_H, crediterPoints, type Employe } from "../src/services/points";
import { db, pool } from "./outils";

afterAll(() => pool.end());

const secretQr = "secret-qr-de-test-0123456789abcdefghijkl";
const cle = () => randomUUID();

async function cafe(regles: Partial<typeof s.reglesPoints.$inferInsert> = {}) {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: `Café ${id}`, slug: `cafe-${id}`, ville: "Oujda" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id, bonusBienvenue: 0, ...regles });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [e] = await db.insert(s.employes).values({ boutiqueId: b.id, nom: "Serveur", role: "serveur", pinHash: "x" }).returning();
  const serveur: Employe = { id: e.id, role: e.role, boutiqueId: b.id, commercantId: c.id };
  const [cl] = await db.insert(s.clients).values({ telephone: `+2126${Math.floor(1e7 + Math.random() * 9e7)}` }).returning();
  return { c, serveur, cl };
}
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

describe("gain envoyé au retour du réseau", () => {
  it("le QR est vérifié à l'heure du scan, pas à l'heure de l'envoi", async () => {
    const { serveur, cl } = await cafe();
    const scan = new Date("2027-05-10T09:00:00Z");
    const { contenu } = emettreQrClient(secretQr, cl.id, scan);
    const maintenant = min(scan, 45); // réseau revenu 45 minutes plus tard
    // Sans l'heure du scan, le QR est expiré.
    await expect(crediterPoints(db, { employe: serveur, identification: { qr: contenu }, montantDh: 20, cleUnique: cle() }, { maintenant, secretQr }))
      .rejects.toMatchObject({ code: "qr_expire" });
    const r = await crediterPoints(db, { employe: serveur, identification: { qr: contenu }, montantDh: 20, cleUnique: cle(), scanneLe: min(scan, 0.5) }, { maintenant, secretQr });
    expect(r.points).toBe(20);
    const m = await db.query.mouvements.findFirst({ where: eq(s.mouvements.id, r.mouvementId) });
    expect(m?.creeLe.toISOString()).toBe(maintenant.toISOString()); // le registre garde l'heure d'enregistrement
    expect(m?.note).toContain("Hors connexion");
    expect(m?.jetonQr).toMatch(/^[0-9a-f]{64}$/);
  });

  it("un même QR ne rapporte qu'une fois, même avec une autre clé", async () => {
    const { serveur, cl } = await cafe({ delaiEntreGainsMinutes: 0 });
    const scan = new Date("2027-05-11T09:00:00Z");
    const { contenu } = emettreQrClient(secretQr, cl.id, scan);
    await crediterPoints(db, { employe: serveur, identification: { qr: contenu }, montantDh: 20, cleUnique: cle() }, { maintenant: scan, secretQr });
    await expect(crediterPoints(db, { employe: serveur, identification: { qr: contenu }, montantDh: 30, cleUnique: cle(), scanneLe: scan }, { maintenant: min(scan, 1), secretQr }))
      .rejects.toMatchObject({ code: "qr_deja_utilise" });
    // La même clé renvoyée reste un simple rejeu.
    const k = cle();
    const { contenu: autre } = emettreQrClient(secretQr, cl.id, min(scan, 2));
    const a = await crediterPoints(db, { employe: serveur, identification: { qr: autre }, montantDh: 10, cleUnique: k, scanneLe: min(scan, 2) }, { maintenant: min(scan, 3), secretQr });
    const b = await crediterPoints(db, { employe: serveur, identification: { qr: autre }, montantDh: 10, cleUnique: k, scanneLe: min(scan, 2) }, { maintenant: min(scan, 4), secretQr });
    expect(b).toMatchObject({ mouvementId: a.mouvementId, rejoue: true });
  });

  it(`refuse une heure de scan de plus de ${HORS_CONNEXION_MAX_H} h, ou dans le futur`, async () => {
    const { serveur, cl } = await cafe();
    const maintenant = new Date("2027-05-12T20:00:00Z");
    const vieux = min(maintenant, -(HORS_CONNEXION_MAX_H * 60 + 1));
    await expect(crediterPoints(db, { employe: serveur, identification: { qr: emettreQrClient(secretQr, cl.id, vieux).contenu }, montantDh: 20, cleUnique: cle(), scanneLe: vieux }, { maintenant, secretQr }))
      .rejects.toMatchObject({ code: "hors_connexion_trop_ancien" });
    const futur = min(maintenant, 5);
    await expect(crediterPoints(db, { employe: serveur, identification: { telephone: cl.telephone }, montantDh: 20, cleUnique: cle(), scanneLe: futur }, { maintenant, secretQr }))
      .rejects.toMatchObject({ code: "hors_connexion_trop_ancien" });
  });
});

describe("file d'attente du téléphone", () => {
  const stockage = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  const op = (montantDh: number) => ({ cle: randomUUID(), telephone: "0611223344", montantDh, scanneLe: new Date().toISOString() });

  it("envoie dans l'ordre, garde le reste si le réseau retombe", async () => {
    const st = stockage();
    const [a, b, c] = [op(10), op(20), op(30)];
    [a, b, c].forEach((x) => garder(st, x));
    garder(st, a); // même clé : gardée une seule fois
    expect(operationsEnAttente(st)).toHaveLength(3);
    const vus: number[] = [];
    const envoyer: Envoyeur = async (x) => { vus.push(x.montantDh); return x.montantDh === 30 ? null : { statut: 201, json: {} }; };
    expect(await envoyerFile(st, envoyer)).toEqual({ envoyees: 2, refusees: 0, restantes: 1 });
    expect(vus).toEqual([10, 20, 30]);
    expect(operationsEnAttente(st).map((x) => x.cle)).toEqual([c.cle]);
  });

  it("une opération refusée passe dans la liste des refus ; session expirée ou erreur serveur : on réessaiera", async () => {
    const st = stockage();
    const [a, b] = [op(10), op(20)];
    garder(st, a); garder(st, b);
    expect(await envoyerFile(st, async (x) => (x.cle === a.cle ? { statut: 409, json: { erreur: "qr_deja_utilise" } } : { statut: 401, json: null })))
      .toEqual({ envoyees: 0, refusees: 1, restantes: 1 });
    expect(operationsRefusees(st)).toMatchObject([{ cle: a.cle, erreur: "qr_deja_utilise" }]);
    expect(await envoyerFile(st, async () => ({ statut: 503, json: null }))).toMatchObject({ restantes: 1 });
    expect(await envoyerFile(st, async () => ({ statut: 200, json: {} }))).toEqual({ envoyees: 1, refusees: 0, restantes: 0 });
  });

  it(`pas plus de ${FILE_MAX} opérations gardées ; stockage abîmé = file vide`, () => {
    const st = stockage();
    for (let i = 0; i < FILE_MAX; i++) expect(garder(st, op(i + 1))).toBe(true);
    expect(garder(st, op(1))).toBe(false);
    st.setItem("fid_caisse_file", "{pas du json");
    expect(operationsEnAttente(st)).toEqual([]);
  });
});
