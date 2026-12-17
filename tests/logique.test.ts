import { describe, expect, it } from "vitest";
import { calculerPoints, pointsManquants } from "../src/lib/points";
import { hacherPin, verifierPin } from "../src/lib/pin";
import { normaliserTelephoneMaroc } from "../src/lib/telephone";

const cafe = { mode: "montant" as const, pointsParDirham: 1, pointsParVisite: 1, minimumAchatDh: 5, plafondTicketDh: 500 };

describe("calcul des points", () => {
  it("1 point par dirham, arrondi à l'inférieur", () => {
    expect(calculerPoints(36, cafe)).toEqual({ ok: true, points: 36 });
    expect(calculerPoints(36.9, cafe)).toEqual({ ok: true, points: 36 });
  });
  it("taux différent (1,5 pt / DH)", () => {
    expect(calculerPoints(20, { ...cafe, pointsParDirham: 1.5 })).toEqual({ ok: true, points: 30 });
  });
  it("pas de points sous le minimum ou au-dessus du plafond", () => {
    expect(calculerPoints(4, cafe)).toEqual({ ok: false, raison: "sous_minimum" });
    expect(calculerPoints(800, cafe)).toEqual({ ok: false, raison: "au_dessus_plafond" });
    expect(calculerPoints(-3, cafe)).toEqual({ ok: false, raison: "montant_invalide" });
    expect(calculerPoints(NaN, cafe)).toEqual({ ok: false, raison: "montant_invalide" });
  });
  it("mode visite (carte tampon) : un tampon par passage", () => {
    expect(calculerPoints(36, { ...cafe, mode: "visite" })).toEqual({ ok: true, points: 1 });
  });
  it("points manquants pour la prochaine récompense", () => {
    expect(pointsManquants(96, 120)).toBe(24);
    expect(pointsManquants(156, 120)).toBe(0);
  });
});

describe("PIN employé", () => {
  it("haché, vérifiable, jamais stocké en clair", () => {
    const h = hacherPin("1234");
    expect(h).not.toContain("1234");
    expect(verifierPin("1234", h)).toBe(true);
    expect(verifierPin("4321", h)).toBe(false);
    expect(() => hacherPin("12")).toThrow();
  });
});

describe("numéro marocain", () => {
  it.each([
    ["0612345678", "+212612345678"],
    ["06 12 34 56 78", "+212612345678"],
    ["+212 7 12 34 56 78", "+212712345678"],
    ["00212612345678", "+212612345678"],
    ["0522123456", "+212522123456"],
  ])("%s → %s", (entree, attendu) => expect(normaliserTelephoneMaroc(entree)).toBe(attendu));
  it.each(["12345", "0812345678", "+33612345678", ""])("refuse %s", (e) => expect(normaliserTelephoneMaroc(e)).toBeNull());
});
