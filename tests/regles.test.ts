import { afterAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { schema as s } from "../src/db";
import { rejoindreCommerceParId } from "../src/services/comptes";
import { crediterPoints, type Employe } from "../src/services/points";
import { SchemaRegles, lireRegles, modifierRegles } from "../src/services/regles";
import { db, pool } from "./outils";

afterAll(() => pool.end());
const t0 = new Date("2027-02-03T09:00:00Z");
const apres = (min: number) => new Date(t0.getTime() + min * 60_000);

async function commerce() {
  const id = randomUUID().slice(0, 8);
  const [c] = await db.insert(s.commercants).values({ nom: id, slug: `regles-${id}`, ville: "Fès" }).returning();
  await db.insert(s.reglesPoints).values({ commercantId: c.id });
  const [b] = await db.insert(s.boutiques).values({ commercantId: c.id }).returning();
  const [e] = await db.insert(s.employes).values({ boutiqueId: b.id, nom: "Patron", role: "patron", pinHash: "x" }).returning();
  return { id: e.id, role: "patron", boutiqueId: b.id, commercantId: c.id } as Employe;
}

describe("règles de points réglées par le patron", () => {
  it("s'appliquent aux inscriptions et aux achats suivants, avec un plafond du jour adapté", async () => {
    const patron = await commerce();
    const regles = { pointsParDirham: 2, minimumAchatDh: 10, bonusBienvenue: 50, delaiEntreGainsMinutes: 3 };
    expect(await modifierRegles(db, { employe: patron, regles }, { maintenant: t0 })).toEqual(regles);
    expect(await lireRegles(db, patron)).toEqual(regles);

    const telephone = `+2126${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const [client] = await db.insert(s.clients).values({ telephone }).returning();
    expect((await rejoindreCommerceParId(db, client.id, patron.commercantId, t0)).bonus).toBe(50);
    const achat = (montantDh: number, min: number) => crediterPoints(db,
      { employe: patron, identification: { telephone }, montantDh, cleUnique: randomUUID() }, { maintenant: apres(min), secretQr: "x".repeat(32) });
    await expect(achat(9, 0)).rejects.toMatchObject({ code: "sous_minimum" });
    // 300 DH × 2 = 600 points : au-dessus de l'ancien plafond de 500 par jour.
    expect(await achat(300, 0)).toMatchObject({ points: 600, solde: 650 });
    await expect(achat(20, 2)).rejects.toMatchObject({ code: "trop_rapproche" });
    expect(await achat(20, 3)).toMatchObject({ points: 40 });
  });

  it("un serveur ne peut ni les lire ni les changer, et l'autre commerce ne bouge pas", async () => {
    const a = await commerce(), b = await commerce();
    const regles = { pointsParDirham: 3, minimumAchatDh: 5, bonusBienvenue: 0, delaiEntreGainsMinutes: 1 };
    await expect(modifierRegles(db, { employe: { ...a, role: "serveur" }, regles }, { maintenant: t0 })).rejects.toMatchObject({ code: "interdit" });
    await modifierRegles(db, { employe: a, regles }, { maintenant: t0 });
    expect((await lireRegles(db, b)).pointsParDirham).toBe(1);
    const [l] = await db.select().from(s.journal).where(eq(s.journal.cible, `commercant:${a.commercantId}`));
    expect(l).toMatchObject({ action: "regles.modifiees", details: { avant: { pointsParDirham: 1 }, apres: { pointsParDirham: 3 } } });
  });

  it("refuse les valeurs hors limites", () => {
    const ok = { pointsParDirham: 0.5, minimumAchatDh: 5, bonusBienvenue: 20, delaiEntreGainsMinutes: 10 };
    expect(SchemaRegles.safeParse(ok).success).toBe(true);
    for (const x of [{ pointsParDirham: 0 }, { pointsParDirham: 11 }, { pointsParDirham: 0.333 }, { minimumAchatDh: 0 }, { bonusBienvenue: -1 }, { delaiEntreGainsMinutes: 0 }]) {
      expect(SchemaRegles.safeParse({ ...ok, ...x }).success).toBe(false);
    }
  });
});
