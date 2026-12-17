/**
 * Calcul des points d'un achat. Fonction pure : les contrôles qui demandent la
 * base (plafond du jour, délai entre gains) viendront en semaines 3-4.
 */
export type ReglesCalcul = {
  mode: "montant" | "visite";
  pointsParDirham: number;
  pointsParVisite: number;
  minimumAchatDh: number;
  plafondTicketDh: number;
};

export type ResultatCalcul =
  | { ok: true; points: number }
  | { ok: false; raison: "montant_invalide" | "sous_minimum" | "au_dessus_plafond" };

export function calculerPoints(montantDh: number, r: ReglesCalcul): ResultatCalcul {
  if (!Number.isFinite(montantDh) || montantDh <= 0) return { ok: false, raison: "montant_invalide" };
  if (montantDh < r.minimumAchatDh) return { ok: false, raison: "sous_minimum" };
  if (montantDh > r.plafondTicketDh) return { ok: false, raison: "au_dessus_plafond" };
  if (r.mode === "visite") return { ok: true, points: r.pointsParVisite };
  // Arrondi à l'inférieur : 36,90 DH × 1 = 36 points (on ne donne pas de fraction).
  const points = Math.floor(Math.round(montantDh * 100) * r.pointsParDirham / 100);
  return points > 0 ? { ok: true, points } : { ok: false, raison: "sous_minimum" };
}

/** « encore 24 points pour un café offert » */
export function pointsManquants(solde: number, prixPoints: number): number {
  return Math.max(0, prixPoints - solde);
}
