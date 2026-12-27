/**
 * Semaine 6 : statistiques du commerçant (patron seulement).
 *
 * Les chiffres suivent ceux que montrent les outils de référence :
 * - Square Loyalty : clients inscrits, visites, récompenses utilisées, part des
 *   ventes faites par des clients fidèles ;
 * - Stamp Me : taux de retour (clients revenus au moins deux fois) et activité
 *   par employé.
 *
 * Un gain annulé n'est jamais compté. Les jours sont ceux du Maroc (Africa/Casablanca).
 */
import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { peut } from "@/lib/droits";
import { FUSEAU, type Employe } from "./points";
import { ErreurOffre } from "./offres";

export const PERIODES_STATS = [7, 30, 90] as const;
export type PeriodeStats = (typeof PERIODES_STATS)[number];

/** Gains non annulés d'un commerce, depuis `debut`. */
const gainsValides = (commercantId: string, debut: string) => sql`
  SELECT m.id, m.carte_id, m.employe_id, m.points, m.montant_dh, m.cree_le,
         (m.cree_le AT TIME ZONE ${FUSEAU})::date AS jour
    FROM mouvements m JOIN cartes c ON c.id = m.carte_id
   WHERE c.commercant_id = ${commercantId} AND m.type = 'gain' AND m.cree_le >= ${debut}::timestamptz
     AND NOT EXISTS (SELECT 1 FROM mouvements a WHERE a.annule_mouvement_id = m.id)`;

export async function statistiquesCommerce(db: Db, employe: Employe, p: { jours: PeriodeStats }, ctx: { maintenant: Date }) {
  if (!peut(employe.role, "voirStatistiques")) throw new ErreurOffre("interdit");
  const c = employe.commercantId;
  const maintenant = ctx.maintenant.toISOString();

  // Début de la période : minuit (heure du Maroc), il y a `jours - 1` jours.
  const { rows: [bornes] } = await db.execute<{ debut: string; aujourdhui: string }>(sql`
    SELECT ((date_trunc('day', ${maintenant}::timestamptz AT TIME ZONE ${FUSEAU}) - make_interval(days => ${p.jours - 1}))
             AT TIME ZONE ${FUSEAU})::text AS debut,
           (${maintenant}::timestamptz AT TIME ZONE ${FUSEAU})::date::text AS aujourdhui`);
  const debut = bornes.debut;

  const [resume, parJour, employes, recompenses] = await Promise.all([
    db.execute<{
      inscrits: number; nouveaux: number; actifs: number; revenus: number; visites: number;
      points_donnes: number; chiffre_dh: string | null; points_en_circulation: number; recompenses_servies: number;
    }>(sql`
      WITH g AS (${gainsValides(c, debut)}),
           par_carte AS (SELECT carte_id, count(DISTINCT jour) AS jours FROM g GROUP BY carte_id)
      SELECT (SELECT count(*)::int FROM cartes WHERE commercant_id = ${c}) AS inscrits,
             (SELECT count(*)::int FROM cartes WHERE commercant_id = ${c} AND cree_le >= ${debut}::timestamptz) AS nouveaux,
             (SELECT count(*)::int FROM par_carte) AS actifs,
             (SELECT count(*)::int FROM par_carte WHERE jours >= 2) AS revenus,
             (SELECT count(*)::int FROM (SELECT DISTINCT carte_id, jour FROM g) v) AS visites,
             (SELECT COALESCE(sum(points), 0)::int FROM g) AS points_donnes,
             (SELECT sum(montant_dh)::text FROM g) AS chiffre_dh,
             (SELECT COALESCE(sum(solde), 0)::int FROM cartes WHERE commercant_id = ${c}) AS points_en_circulation,
             (SELECT count(*)::int FROM echanges e JOIN cartes ca ON ca.id = e.carte_id
               WHERE ca.commercant_id = ${c} AND e.statut = 'valide' AND e.valide_le >= ${debut}::timestamptz) AS recompenses_servies`),
    db.execute<{ jour: string; visites: number; points: number }>(sql`
      WITH g AS (${gainsValides(c, debut)})
      SELECT j::date::text AS jour,
             (SELECT count(DISTINCT carte_id)::int FROM g WHERE g.jour = j::date) AS visites,
             (SELECT COALESCE(sum(points), 0)::int FROM g WHERE g.jour = j::date) AS points
        FROM generate_series(${bornes.aujourdhui}::date - ${p.jours - 1}::int, ${bornes.aujourdhui}::date, interval '1 day') j
       ORDER BY j`),
    db.execute<{ id: string; nom: string; role: string; gains: number; points: number }>(sql`
      WITH g AS (${gainsValides(c, debut)})
      SELECT e.id, e.nom, e.role::text, count(g.id)::int AS gains, COALESCE(sum(g.points), 0)::int AS points
        FROM employes e JOIN boutiques b ON b.id = e.boutique_id
        LEFT JOIN g ON g.employe_id = e.id
       WHERE b.commercant_id = ${c} AND (e.actif OR g.id IS NOT NULL)
       GROUP BY e.id, e.nom, e.role
       ORDER BY gains DESC, e.nom`),
    db.execute<{ nom: string; nom_ar: string | null; servies: number }>(sql`
      SELECT r.nom, r.nom_ar, count(*)::int AS servies
        FROM echanges e JOIN recompenses r ON r.id = e.recompense_id
       WHERE r.commercant_id = ${c} AND e.statut = 'valide' AND e.valide_le >= ${debut}::timestamptz
       GROUP BY r.id, r.nom, r.nom_ar ORDER BY servies DESC, r.nom LIMIT 5`),
  ]);

  const r = resume.rows[0];
  return {
    jours: p.jours,
    debut: new Date(debut).toISOString(),
    clientsInscrits: r.inscrits,
    nouveauxClients: r.nouveaux,
    clientsActifs: r.actifs,
    clientsRevenus: r.revenus,
    /** Part des clients venus dans la période qui sont revenus au moins un autre jour. */
    tauxRetour: r.actifs ? Math.round((r.revenus / r.actifs) * 100) : 0,
    visites: r.visites,
    pointsDonnes: r.points_donnes,
    /** Montant des achats saisis à la caisse (mode « au montant » seulement). */
    chiffreDh: r.chiffre_dh ? Number(r.chiffre_dh) : 0,
    pointsEnCirculation: r.points_en_circulation,
    recompensesServies: r.recompenses_servies,
    parJour: parJour.rows,
    employes: employes.rows,
    recompenses: recompenses.rows.map((x) => ({ nom: x.nom, nomAr: x.nom_ar, servies: x.servies })),
  };
}

export type Statistiques = Awaited<ReturnType<typeof statistiquesCommerce>>;
