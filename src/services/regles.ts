/**
 * Règles de points réglées par le patron. Elles valent pour les achats et les
 * inscriptions suivants : les points déjà gagnés et le prix des récompenses ne bougent pas.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import * as s from "@/db/schema";
import { peut } from "@/lib/droits";
import type { Employe } from "./points";

export class ErreurRegles extends Error {
  constructor(public code: "interdit" | "regles_introuvables") {
    super(code);
  }
}

export const SchemaRegles = z.object({
  pointsParDirham: z.number().min(0.1).max(10).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6),
  minimumAchatDh: z.number().int().min(1).max(200),
  bonusBienvenue: z.number().int().min(0).max(500),
  /** Au moins 1 minute : deux scans à la suite pour un même achat ne comptent jamais deux fois. */
  delaiEntreGainsMinutes: z.number().int().min(1).max(1440),
});
export type Regles = z.infer<typeof SchemaRegles>;

const versRegles = (r: typeof s.reglesPoints.$inferSelect): Regles => ({
  pointsParDirham: Number(r.pointsParDirham), minimumAchatDh: Number(r.minimumAchatDh),
  bonusBienvenue: r.bonusBienvenue, delaiEntreGainsMinutes: r.delaiEntreGainsMinutes,
});

export async function lireRegles(db: Db, employe: Employe) {
  if (!peut(employe.role, "reglerPoints")) throw new ErreurRegles("interdit");
  const r = await db.query.reglesPoints.findFirst({ where: eq(s.reglesPoints.commercantId, employe.commercantId) });
  if (!r) throw new ErreurRegles("regles_introuvables");
  return versRegles(r);
}

export async function modifierRegles(db: Db, p: { employe: Employe; regles: Regles }, ctx: { maintenant: Date }) {
  const avant = await lireRegles(db, p.employe);
  return db.transaction(async (tx) => {
    const [{ plafondTicketDh }] = await tx.select({ plafondTicketDh: s.reglesPoints.plafondTicketDh }).from(s.reglesPoints)
      .where(eq(s.reglesPoints.commercantId, p.employe.commercantId)).for("update");
    const [r] = await tx.update(s.reglesPoints).set({
      pointsParDirham: String(p.regles.pointsParDirham), minimumAchatDh: String(p.regles.minimumAchatDh),
      bonusBienvenue: p.regles.bonusBienvenue, delaiEntreGainsMinutes: p.regles.delaiEntreGainsMinutes,
      // Le plafond du jour suit le taux (500 DH × 1 = 500 par défaut), sinon un gros achat serait refusé à 2 points par DH.
      ...(p.regles.pointsParDirham !== avant.pointsParDirham
        ? { plafondPointsJour: Math.ceil(Number(plafondTicketDh) * p.regles.pointsParDirham) } : {}),
      misAJourLe: ctx.maintenant,
    }).where(eq(s.reglesPoints.commercantId, p.employe.commercantId)).returning();
    const apres = versRegles(r);
    await tx.insert(s.journal).values({
      acteur: `employe:${p.employe.id}`, action: "regles.modifiees", cible: `commercant:${p.employe.commercantId}`, details: { avant, apres },
    });
    return apres;
  });
}
