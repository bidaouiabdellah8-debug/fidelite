import { afterAll, describe, expect, it } from "vitest";
import { modeEssai } from "../src/lib/essai";
import { demanderCode } from "../src/services/comptes";
import { db, pool } from "./outils";

afterAll(() => pool.end());

describe("mode essai", () => {
  it("est éteint par défaut et dès qu'un vrai fournisseur de codes est configuré", () => {
    expect(modeEssai({})).toBe(false);
    expect(modeEssai({ MODE_ESSAI: "1" })).toBe(true);
    expect(modeEssai({ MODE_ESSAI: "1", CODE_FOURNISSEUR: "envoisms" })).toBe(false);
  });

  it("permet de changer de faux client sans attendre, mais la limite reste sinon", async () => {
    const ctx = { maintenant: new Date(), secret: "s".repeat(32), envoyeur: { envoyer: async () => {} } };
    const telephone = "0600000099";
    for (let i = 0; i < 7; i++) await demanderCode(db, { telephone }, { ...ctx, sansLimiteEnvoi: true });
    await expect(demanderCode(db, { telephone }, ctx)).rejects.toMatchObject({ code: "trop_tot" });
  });
});
