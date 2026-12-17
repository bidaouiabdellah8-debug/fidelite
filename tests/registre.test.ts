import { afterAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { schema as s } from "../src/db";
import { cle, db, nouvelleCarte, pool } from "./outils";

afterAll(() => pool.end());

const solde = async (carteId: string) =>
  (await db.select().from(s.cartes).where(eq(s.cartes.id, carteId)))[0].solde;

/** Message d'erreur PostgreSQL (drizzle l'emballe dans `cause`). */
async function erreurDe(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) {
    const err = e as { message?: string; cause?: { message?: string } };
    return `${err.message ?? ""} ${err.cause?.message ?? ""}`;
  }
  throw new Error("La requête aurait dû échouer");
}

describe("registre des points", () => {
  it("le solde suit la somme des mouvements", async () => {
    const { carte } = await nouvelleCarte();
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "bonus", points: 20, cleUnique: cle() });
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 36, montantDh: "36", cleUnique: cle() });
    expect(await solde(carte.id)).toBe(56);
    const ecarts = await db.execute(sql`SELECT * FROM controle_soldes WHERE solde_cache <> solde_registre`);
    expect(ecarts.rows).toHaveLength(0);
  });

  it("un même achat (même clé unique) n'est jamais compté deux fois", async () => {
    const { carte } = await nouvelleCarte();
    const k = cle();
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 36, cleUnique: k });
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 36, cleUnique: k })))
      .toMatch(/unique|duplicate/i);
    expect(await solde(carte.id)).toBe(36);
  });

  it("refuse un échange qui rendrait le solde négatif", async () => {
    const { carte } = await nouvelleCarte();
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 100, cleUnique: cle() });
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: -120, cleUnique: cle() })))
      .toMatch(/solde_non_negatif/);
    expect(await solde(carte.id)).toBe(100);
  });

  it("deux échanges simultanés ne peuvent pas dépenser les mêmes points", async () => {
    const { carte } = await nouvelleCarte();
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 150, cleUnique: cle() });
    const resultats = await Promise.allSettled([
      db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: -120, cleUnique: cle() }),
      db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: -120, cleUnique: cle() }),
    ]);
    expect(resultats.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await solde(carte.id)).toBe(30);
  });

  it("interdit de modifier ou supprimer un mouvement", async () => {
    const { carte } = await nouvelleCarte();
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 10, cleUnique: cle() });
    expect(await erreurDe(db.update(s.mouvements).set({ points: 999 }).where(eq(s.mouvements.carteId, carte.id))))
      .toMatch(/ajout seul/);
    expect(await erreurDe(db.delete(s.mouvements).where(eq(s.mouvements.carteId, carte.id))))
      .toMatch(/ajout seul/);
  });

  it("interdit de changer le solde à la main", async () => {
    const { carte } = await nouvelleCarte();
    expect(await erreurDe(db.update(s.cartes).set({ solde: 5000 }).where(eq(s.cartes.id, carte.id))))
      .toMatch(/ne se modifie pas directement/);
  });

  it("une annulation inverse exactement le mouvement, une seule fois", async () => {
    const { carte } = await nouvelleCarte();
    const [gain] = await db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: 36, cleUnique: cle() }).returning();
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "annulation", points: -10, annuleMouvementId: gain.id, cleUnique: cle() })))
      .toMatch(/inverser exactement/);
    await db.insert(s.mouvements).values({ carteId: carte.id, type: "annulation", points: -36, annuleMouvementId: gain.id, cleUnique: cle() });
    expect(await solde(carte.id)).toBe(0);
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "annulation", points: -36, annuleMouvementId: gain.id, cleUnique: cle() })))
      .toMatch(/une_annulation_par_mouvement|unique/);
  });

  it("une annulation ne peut pas viser la carte d'un autre client", async () => {
    const a = await nouvelleCarte();
    const b = await nouvelleCarte();
    const [gain] = await db.insert(s.mouvements).values({ carteId: a.carte.id, type: "gain", points: 50, cleUnique: cle() }).returning();
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: b.carte.id, type: "annulation", points: -50, annuleMouvementId: gain.id, cleUnique: cle() })))
      .toMatch(/n'appartient pas/);
  });

  it("refuse un gain négatif ou un échange positif", async () => {
    const { carte } = await nouvelleCarte();
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "gain", points: -5, cleUnique: cle() })))
      .toMatch(/signe_coherent/);
    expect(await erreurDe(db.insert(s.mouvements).values({ carteId: carte.id, type: "echange", points: 5, cleUnique: cle() })))
      .toMatch(/signe_coherent/);
  });

  it("le journal est en ajout seul", async () => {
    const [ligne] = await db.insert(s.journal).values({ acteur: "test", action: "essai" }).returning();
    expect(await erreurDe(db.delete(s.journal).where(eq(s.journal.id, ligne.id)))).toMatch(/ajout seul/);
  });
});
